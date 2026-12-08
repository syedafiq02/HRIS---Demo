import { describe, expect, it } from "vitest";
import { EIS_2024_10, EPF_2025_10, PCB_YA2025, SOCSO_2024_10 } from "@/server/payroll/defaults";
import { calculatePayroll, percentToBps, type ComponentFlags, type PayrollInput } from "@/server/payroll/engine";

const RM = (n: number) => Math.round(n * 100);
const ALL: ComponentFlags = { epfApplicable: true, socsoApplicable: true, eisApplicable: true, taxable: true, isAdditionalRemuneration: false };
const OT_FLAGS: ComponentFlags = { epfApplicable: false, socsoApplicable: true, eisApplicable: true, taxable: true, isAdditionalRemuneration: false };

function input(over: Partial<PayrollInput> = {}): PayrollInput {
  return {
    year: 2026,
    month: 6,
    calendarDaysInPeriod: 30,
    calendarDaysEmployed: 30,
    basicSalarySen: RM(3000),
    basicFlags: ALL,
    fixedItems: [],
    variableItems: [],
    unpaidLeaveDays: 0,
    absentDays: 0,
    overtime: [],
    overtimeFlags: OT_FLAGS,
    settings: { dailyRateDivisor: 26, normalHoursPerDay: 8, deductAbsence: true },
    person: { age: 30, citizenship: "CITIZEN", taxResident: true, taxCategory: 1, childReliefSen: 0, disabledSelf: false, disabledSpouse: false, zakatMonthlySen: 0, epfEmployeeRateBpsOverride: null, eisExempt: false },
    ytd: { normalTaxableSen: 0, additionalTaxableSen: 0, epfSen: 0, pcbSen: 0, zakatSen: 0 },
    rules: {
      epf: { versionId: "epf-v", version: "EPF-2025-10", params: EPF_2025_10 },
      socso: { versionId: "socso-v", version: "SOCSO-2024-10", params: SOCSO_2024_10 },
      eis: { versionId: "eis-v", version: "EIS-2024-10", params: EIS_2024_10 },
      pcb: { versionId: "pcb-v", version: "PCB-YA2025", params: PCB_YA2025 },
    },
    ...over,
  };
}

const line = (r: ReturnType<typeof calculatePayroll>, code: string) => r.deductions.find((d) => d.code === code)?.amountSen ?? 0;

describe("payroll engine", () => {
  it("full month RM3,000: gross, statutory lines and net reconcile", () => {
    const r = calculatePayroll(input());
    expect(r.grossSen).toBe(RM(3000));
    expect(line(r, "EPF_EE")).toBe(RM(330));
    expect(line(r, "EPF_ER")).toBe(RM(390));
    const employee = line(r, "EPF_EE") + line(r, "SOCSO_EE") + line(r, "EIS_EE") + line(r, "PCB");
    expect(r.totalDeductionsSen).toBe(employee);
    expect(r.netSen).toBe(r.grossSen - r.totalDeductionsSen);
    expect(r.employerCostSen).toBe(r.grossSen + line(r, "EPF_ER") + line(r, "SOCSO_ER") + line(r, "EIS_ER"));
    expect(r.warnings).toEqual([]);
  });

  it("every statutory line records the rule version it was calculated with", () => {
    const r = calculatePayroll(input());
    expect(r.deductions.find((d) => d.code === "EPF_EE")?.ruleVersionId).toBe("epf-v");
    expect(r.deductions.find((d) => d.code === "PCB")?.ruleVersionId).toBe("pcb-v");
    expect([r.epf.ruleVersion, r.socso.ruleVersion, r.eis.ruleVersion, r.pcb.ruleVersion]).toEqual(["EPF-2025-10", "SOCSO-2024-10", "EIS-2024-10", "PCB-YA2025"]);
  });

  it("prorates basic and recurring allowances for a mid-month joiner, with a warning", () => {
    const r = calculatePayroll(
      input({
        calendarDaysEmployed: 15,
        fixedItems: [{ code: "TRANS", name: "Transport", category: "FIXED_ALLOWANCE", type: "EARNING", amountSen: RM(200), ...ALL }],
      }),
    );
    expect(r.basicSalarySen).toBe(RM(1500));
    expect(r.earnings.find((e) => e.code === "TRANS")?.amountSen).toBe(RM(100));
    expect(r.warnings.join(" ")).toMatch(/15\/30/);
  });

  it("deducts unpaid leave at the ordinary daily rate (basic / 26)", () => {
    const r = calculatePayroll(input({ unpaidLeaveDays: 2 }));
    // 3000 / 26 = 115.3846… × 2 = 230.77
    const unpaid = r.earnings.find((e) => e.category === "UNPAID_LEAVE");
    expect(unpaid?.amountSen).toBe(-RM(230.77));
    expect(r.grossSen).toBe(RM(3000) - RM(230.77));
    expect(r.wages.epfSen).toBe(r.grossSen);
  });

  it("deducts absences only when the setting is on", () => {
    const on = calculatePayroll(input({ absentDays: 1 }));
    const off = calculatePayroll(input({ absentDays: 1, settings: { dailyRateDivisor: 26, normalHoursPerDay: 8, deductAbsence: false } }));
    expect(on.grossSen).toBe(RM(3000) - RM(115.38));
    expect(off.grossSen).toBe(RM(3000));
  });

  it("never deducts more than the prorated basic", () => {
    const r = calculatePayroll(input({ calendarDaysEmployed: 3, unpaidLeaveDays: 20 }));
    expect(r.earnings.find((e) => e.category === "UNPAID_LEAVE")?.amountSen).toBe(-r.basicSalarySen);
  });

  it("pays overtime at the hourly rate × multiplier, grouped by multiplier", () => {
    const r = calculatePayroll(
      input({
        overtime: [
          { minutes: 60, multiplier: 1.5, dayType: "NORMAL" },
          { minutes: 60, multiplier: 1.5, dayType: "NORMAL" },
          { minutes: 240, multiplier: 2, dayType: "REST_DAY" },
        ],
      }),
    );
    // hourly = 3000 / 26 / 8 = 14.4230…
    const ot15 = r.earnings.find((e) => e.code === "OT_1.5");
    const ot2 = r.earnings.find((e) => e.code === "OT_2.0");
    expect(ot15?.amountSen).toBe(RM(43.27)); // 14.423 × 1.5 × 2 h
    expect(ot2?.amountSen).toBe(RM(115.38)); // 14.423 × 2 × 4 h
    expect(r.overtimeHours).toBe(6);
    // Overtime is excluded from EPF wages (flag) but included in SOCSO/EIS wages.
    expect(r.wages.epfSen).toBe(RM(3000));
    expect(r.wages.socsoSen).toBe(RM(3000) + RM(43.27) + RM(115.38));
  });

  it("treats a bonus as additional remuneration and splits EPF relief accordingly", () => {
    const r = calculatePayroll(
      input({ variableItems: [{ code: "BONUS", name: "Bonus", category: "BONUS", type: "EARNING", amountSen: RM(3000), ...ALL, isAdditionalRemuneration: true }] }),
    );
    expect(r.wages.taxableAdditionalSen).toBe(RM(3000));
    expect(r.wages.taxableNormalSen).toBe(RM(3000));
    expect(r.epf.normalEmployeeSen).toBe(RM(330));
    expect(r.epf.additionalEmployeeSen).toBe(r.epf.employeeSen - RM(330));
    expect(r.epf.additionalEmployeeSen).toBeGreaterThan(0);
  });

  it("applies a voluntary EPF employee rate override", () => {
    const r = calculatePayroll(input({ person: { ...input().person, epfEmployeeRateBpsOverride: percentToBps(15) } }));
    expect(line(r, "EPF_EE")).toBeGreaterThan(RM(330));
    expect(line(r, "EPF_ER")).toBe(RM(390));
  });

  it("respects EIS exemption and records zakat as a deduction", () => {
    const r = calculatePayroll(input({ person: { ...input().person, eisExempt: true, zakatMonthlySen: RM(50) } }));
    expect(r.eis.employeeSen).toBe(0);
    expect(line(r, "ZAKAT")).toBe(RM(50));
    expect(r.zakatSen).toBe(RM(50));
  });

  it("warns when net pay would be negative", () => {
    const r = calculatePayroll(input({ variableItems: [{ code: "LOAN", name: "Loan recovery", category: "OTHER_DEDUCTION", type: "DEDUCTION", amountSen: RM(5000), ...ALL }] }));
    expect(r.netSen).toBeLessThan(0);
    expect(r.warnings.join(" ")).toMatch(/negative/i);
  });

  it("percentToBps converts percentages and passes through nulls", () => {
    expect(percentToBps(11)).toBe(1100);
    expect(percentToBps(5.5)).toBe(550);
    expect(percentToBps(null)).toBeNull();
  });
});
