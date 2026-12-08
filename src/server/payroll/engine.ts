/**
 * Pure payroll calculation for one employee and one period. No database access — the payroll
 * service gathers inputs (salary structure, attendance, approved overtime, YTD figures, rule
 * versions) and persists the returned breakdown as an immutable snapshot.
 */
import { applyBps, roundSen, type Sen } from "@/lib/money";
import {
  calculateEis,
  calculateEpf,
  calculatePcb,
  calculateSocso,
  type CitizenshipKind,
  type ContributionResult,
  type EisParams,
  type EpfParams,
  type PcbParams,
  type PcbResult,
  type SocsoParams,
  type TaxCategory,
} from "./statutory";

export type ComponentCategory =
  | "BASIC"
  | "FIXED_ALLOWANCE"
  | "VARIABLE_ALLOWANCE"
  | "OVERTIME"
  | "BONUS"
  | "INCENTIVE"
  | "COMMISSION"
  | "UNPAID_LEAVE"
  | "OTHER_DEDUCTION";

export type ComponentFlags = {
  epfApplicable: boolean;
  socsoApplicable: boolean;
  eisApplicable: boolean;
  taxable: boolean;
  isAdditionalRemuneration: boolean;
};

export type PayItemInput = ComponentFlags & {
  code: string;
  name: string;
  category: ComponentCategory;
  type: "EARNING" | "DEDUCTION";
  amountSen: Sen;
};

export type OvertimeInput = { minutes: number; multiplier: number; dayType: string };

export type RuleRef<P> = { versionId: string; version: string; params: P };

export type PayrollInput = {
  year: number;
  month: number;
  calendarDaysInPeriod: number;
  /** Calendar days the employee was employed within the period (proration for joiners/leavers). */
  calendarDaysEmployed: number;
  basicSalarySen: Sen;
  basicFlags: ComponentFlags;
  fixedItems: PayItemInput[]; // recurring structure items (prorated with basic)
  variableItems: PayItemInput[]; // one-off items for this period (not prorated)
  unpaidLeaveDays: number;
  absentDays: number;
  overtime: OvertimeInput[];
  overtimeFlags: ComponentFlags;
  settings: {
    dailyRateDivisor: number; // e.g. 26 (Employment Act s.60I ordinary rate of pay)
    normalHoursPerDay: number; // e.g. 8
    deductAbsence: boolean;
  };
  person: {
    age: number;
    citizenship: CitizenshipKind;
    taxResident: boolean;
    taxCategory: TaxCategory;
    childReliefSen: Sen;
    disabledSelf: boolean;
    disabledSpouse: boolean;
    zakatMonthlySen: Sen;
    epfEmployeeRateBpsOverride: number | null;
    eisExempt: boolean;
  };
  ytd: {
    normalTaxableSen: Sen;
    additionalTaxableSen: Sen;
    epfSen: Sen;
    pcbSen: Sen;
    zakatSen: Sen;
  };
  rules: {
    epf: RuleRef<EpfParams>;
    socso: RuleRef<SocsoParams>;
    eis: RuleRef<EisParams>;
    pcb: RuleRef<PcbParams>;
  };
};

export type EarningLine = ComponentFlags & {
  code: string;
  name: string;
  category: ComponentCategory;
  amountSen: Sen;
  quantity?: number;
  rate?: number;
};

export type DeductionLine = {
  kind: "EMPLOYEE_STATUTORY" | "EMPLOYER_STATUTORY" | "OTHER";
  code: string;
  name: string;
  amountSen: Sen;
  ruleVersionId?: string;
};

export type PayrollResult = {
  earnings: EarningLine[];
  deductions: DeductionLine[];
  basicSalarySen: Sen;
  grossSen: Sen;
  totalDeductionsSen: Sen;
  netSen: Sen;
  employerCostSen: Sen;
  epf: ContributionResult & { normalEmployeeSen: Sen; additionalEmployeeSen: Sen; ruleVersion: string };
  socso: ContributionResult & { ruleVersion: string };
  eis: ContributionResult & { ruleVersion: string };
  pcb: PcbResult & { ruleVersion: string };
  zakatSen: Sen;
  wages: { epfSen: Sen; epfNormalSen: Sen; socsoSen: Sen; eisSen: Sen; taxableNormalSen: Sen; taxableAdditionalSen: Sen };
  rates: { dailyRateSen: number; hourlyRateSen: number };
  overtimeHours: number;
  warnings: string[];
};

function prorate(amount: Sen, employed: number, total: number): Sen {
  if (employed >= total) return amount;
  return roundSen((amount * employed) / total);
}

export function calculatePayroll(input: PayrollInput): PayrollResult {
  const warnings: string[] = [];
  const s = input.settings;
  const earnings: EarningLine[] = [];
  const otherDeductions: DeductionLine[] = [];

  // ── Basic (prorated for partial-month employment)
  const basic = prorate(input.basicSalarySen, input.calendarDaysEmployed, input.calendarDaysInPeriod);
  if (input.calendarDaysEmployed < input.calendarDaysInPeriod) {
    warnings.push(`Basic salary prorated for ${input.calendarDaysEmployed}/${input.calendarDaysInPeriod} calendar days employed.`);
  }
  earnings.push({ code: "BASIC", name: "Basic Salary", category: "BASIC", amountSen: basic, ...input.basicFlags });

  // ── Recurring allowances (prorated alike)
  for (const item of input.fixedItems) {
    const amt = prorate(item.amountSen, input.calendarDaysEmployed, input.calendarDaysInPeriod);
    if (item.type === "EARNING") earnings.push({ ...item, amountSen: amt });
    else otherDeductions.push({ kind: "OTHER", code: item.code, name: item.name, amountSen: amt });
  }

  // ── Ordinary rate of pay (Employment Act: monthly basic / 26; hourly = daily / normal hours)
  const dailyRate = input.basicSalarySen / s.dailyRateDivisor;
  const hourlyRate = dailyRate / s.normalHoursPerDay;

  // ── Unpaid leave & unexcused absence reduce basic (and therefore statutory wages)
  const deductibleDays = input.unpaidLeaveDays + (s.deductAbsence ? input.absentDays : 0);
  if (deductibleDays > 0) {
    const amt = Math.min(basic, roundSen(dailyRate * deductibleDays));
    earnings.push({
      code: "UNPAID",
      name: `Unpaid leave / absence (${deductibleDays} day${deductibleDays === 1 ? "" : "s"})`,
      category: "UNPAID_LEAVE",
      amountSen: -amt,
      quantity: deductibleDays,
      rate: Math.round(dailyRate) / 100,
      ...input.basicFlags,
    });
  }

  // ── Approved overtime
  let otMinutes = 0;
  const otByMultiplier = new Map<number, number>();
  for (const ot of input.overtime) {
    otMinutes += ot.minutes;
    otByMultiplier.set(ot.multiplier, (otByMultiplier.get(ot.multiplier) ?? 0) + ot.minutes);
  }
  for (const [mult, minutes] of [...otByMultiplier.entries()].sort((a, b) => a[0] - b[0])) {
    const hours = minutes / 60;
    earnings.push({
      code: `OT_${mult.toFixed(1)}`,
      name: `Overtime ×${mult} (${hours.toFixed(2)} h)`,
      category: "OVERTIME",
      amountSen: roundSen(hourlyRate * mult * hours),
      quantity: Math.round(hours * 100) / 100,
      rate: Math.round(hourlyRate * mult) / 100,
      ...input.overtimeFlags,
    });
  }

  // ── One-off items
  for (const item of input.variableItems) {
    if (item.type === "EARNING") earnings.push({ ...item });
    else otherDeductions.push({ kind: "OTHER", code: item.code, name: item.name, amountSen: item.amountSen });
  }

  const sum = (pred: (e: EarningLine) => boolean) => earnings.filter(pred).reduce((a, e) => a + e.amountSen, 0);
  const gross = sum(() => true);
  const epfWage = Math.max(0, sum((e) => e.epfApplicable));
  const epfNormalWage = Math.max(0, sum((e) => e.epfApplicable && !e.isAdditionalRemuneration));
  const socsoWage = Math.max(0, sum((e) => e.socsoApplicable));
  const eisWage = Math.max(0, sum((e) => e.eisApplicable));
  const taxableNormal = Math.max(0, sum((e) => e.taxable && !e.isAdditionalRemuneration));
  const taxableAdditional = Math.max(0, sum((e) => e.taxable && e.isAdditionalRemuneration));

  const person = { age: input.person.age, citizenship: input.person.citizenship };
  const override = input.person.epfEmployeeRateBpsOverride;

  // ── EPF on total wages; split normal vs additional for the PCB EPF-relief (K1 vs Kt)
  const epf = calculateEpf(epfWage, person, input.rules.epf.params, { employeeRateBpsOverride: override });
  const epfNormalOnly = calculateEpf(epfNormalWage, person, input.rules.epf.params, { employeeRateBpsOverride: override });
  const k1 = Math.min(epfNormalOnly.employeeSen, epf.employeeSen);
  const kt = epf.employeeSen - k1;

  const socso = calculateSocso(socsoWage, person, input.rules.socso.params);
  const eis = calculateEis(eisWage, person, input.rules.eis.params, { exempt: input.person.eisExempt });

  const zakat = input.person.zakatMonthlySen;
  const pcb = calculatePcb(
    {
      month: input.month,
      ytdNormalSen: input.ytd.normalTaxableSen,
      ytdAdditionalSen: input.ytd.additionalTaxableSen,
      ytdEpfSen: input.ytd.epfSen,
      ytdPcbSen: input.ytd.pcbSen,
      ytdZakatSen: input.ytd.zakatSen,
      currentNormalSen: taxableNormal,
      currentNormalEpfSen: k1,
      currentAdditionalSen: taxableAdditional,
      currentAdditionalEpfSen: kt,
      currentZakatSen: zakat,
    },
    {
      resident: input.person.taxResident,
      category: input.person.taxCategory,
      childReliefSen: input.person.childReliefSen,
      disabledSelf: input.person.disabledSelf,
      disabledSpouse: input.person.disabledSpouse,
    },
    input.rules.pcb.params,
  );

  const r = input.rules;
  const allDeductions: DeductionLine[] = [
    { kind: "EMPLOYEE_STATUTORY", code: "EPF_EE", name: "EPF (Employee)", amountSen: epf.employeeSen, ruleVersionId: r.epf.versionId },
    { kind: "EMPLOYEE_STATUTORY", code: "SOCSO_EE", name: "SOCSO (Employee)", amountSen: socso.employeeSen, ruleVersionId: r.socso.versionId },
    { kind: "EMPLOYEE_STATUTORY", code: "EIS_EE", name: "EIS (Employee)", amountSen: eis.employeeSen, ruleVersionId: r.eis.versionId },
    { kind: "EMPLOYEE_STATUTORY", code: "PCB", name: "PCB / MTD", amountSen: pcb.totalSen, ruleVersionId: r.pcb.versionId },
    ...(zakat > 0 ? [{ kind: "OTHER" as const, code: "ZAKAT", name: "Zakat", amountSen: zakat }] : []),
    ...otherDeductions,
    { kind: "EMPLOYER_STATUTORY", code: "EPF_ER", name: "EPF (Employer)", amountSen: epf.employerSen, ruleVersionId: r.epf.versionId },
    { kind: "EMPLOYER_STATUTORY", code: "SOCSO_ER", name: "SOCSO (Employer)", amountSen: socso.employerSen, ruleVersionId: r.socso.versionId },
    { kind: "EMPLOYER_STATUTORY", code: "EIS_ER", name: "EIS (Employer)", amountSen: eis.employerSen, ruleVersionId: r.eis.versionId },
  ];
  const deductions = allDeductions.filter((d) => d.amountSen !== 0 || d.kind === "EMPLOYEE_STATUTORY");

  const totalDeductions = deductions.filter((d) => d.kind !== "EMPLOYER_STATUTORY").reduce((a, d) => a + d.amountSen, 0);
  const employerStatutory = epf.employerSen + socso.employerSen + eis.employerSen;
  const net = gross - totalDeductions;
  if (net < 0) warnings.push("Net pay is negative — review deductions before approval.");
  if (epf.note) warnings.push(`EPF: ${epf.note}`);

  return {
    earnings,
    deductions,
    basicSalarySen: basic,
    grossSen: gross,
    totalDeductionsSen: totalDeductions,
    netSen: net,
    employerCostSen: gross + employerStatutory,
    epf: { ...epf, normalEmployeeSen: k1, additionalEmployeeSen: kt, ruleVersion: r.epf.version },
    socso: { ...socso, ruleVersion: r.socso.version },
    eis: { ...eis, ruleVersion: r.eis.version },
    pcb: { ...pcb, ruleVersion: r.pcb.version },
    zakatSen: zakat,
    wages: { epfSen: epfWage, epfNormalSen: epfNormalWage, socsoSen: socsoWage, eisSen: eisWage, taxableNormalSen: taxableNormal, taxableAdditionalSen: taxableAdditional },
    rates: { dailyRateSen: Math.round(dailyRate), hourlyRateSen: Math.round(hourlyRate) },
    overtimeHours: Math.round((otMinutes / 60) * 100) / 100,
    warnings,
  };
}

/** Helper for callers that need bps from a percentage Decimal (e.g. 11.00 → 1100). */
export function percentToBps(pct: number | null | undefined): number | null {
  if (pct === null || pct === undefined) return null;
  return Math.round(pct * 100);
}

export { applyBps };
