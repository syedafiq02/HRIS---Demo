import type { z } from "zod";
import { db, type DbOrTx, type Tx } from "@/lib/db";
import { DomainError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { senToDecimalString, toSen } from "@/lib/money";
import { addDaysISO, ageAt, daysBetweenInclusive, fromDbDate, type ISODate, monthBounds, toDbDate } from "@/lib/time";
import type { PayrollRunStatus, Prisma, StatutoryCode } from "@/generated/prisma/client";
import type { ruleVersionSchema, salaryComponentSchema, salaryStructureSchema, variableItemSchema, ytdOpeningSchema } from "@/lib/validation/payroll";
import { calculatePayroll, type ComponentFlags, type PayItemInput, type PayrollInput, type PayrollResult } from "../payroll/engine";
import { eisParamsSchema, epfParamsSchema, pcbParamsSchema, socsoParamsSchema, taxCategoryFor } from "../payroll/statutory";
import { audit } from "../audit";
import { assertCan, can, type AuthContext } from "../auth/context";
import { notify, userIdOfEmployee, userIdsWithPermission } from "../notify";
import { countLeaveDays } from "./leave";
import { getSetting } from "./settings";

const FINAL_STATUSES: PayrollRunStatus[] = ["APPROVED", "PAID", "LOCKED"];

// ─────────────────────────── Statutory rule versions ───────────────────────────

const PARAM_SCHEMAS = { EPF: epfParamsSchema, SOCSO: socsoParamsSchema, EIS: eisParamsSchema, PCB: pcbParamsSchema } as const;
type ParamsOf = { EPF: z.infer<typeof epfParamsSchema>; SOCSO: z.infer<typeof socsoParamsSchema>; EIS: z.infer<typeof eisParamsSchema>; PCB: z.infer<typeof pcbParamsSchema> };

export async function activeRuleVersion<C extends StatutoryCode>(code: C, onDate: ISODate, client: DbOrTx = db): Promise<{ versionId: string; version: string; params: ParamsOf[C]; isVerified: boolean }> {
  const v = await client.statutoryRuleVersion.findFirst({
    where: { rule: { code }, effectiveFrom: { lte: toDbDate(onDate) }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: toDbDate(onDate) } }] },
    orderBy: { effectiveFrom: "desc" },
  });
  if (!v) throw new DomainError(`No ${code} rule version is effective on ${onDate}. Configure statutory rules first.`);
  const parsed = PARAM_SCHEMAS[code].safeParse(v.parameters);
  if (!parsed.success) throw new DomainError(`${code} rule version ${v.version} has invalid parameters.`);
  return { versionId: v.id, version: v.version, params: parsed.data as ParamsOf[C], isVerified: v.isVerified };
}

export async function listStatutoryRules() {
  return db.statutoryRule.findMany({ orderBy: { code: "asc" }, include: { versions: { orderBy: { effectiveFrom: "desc" } } } });
}

export async function createRuleVersion(ctx: AuthContext, input: z.infer<typeof ruleVersionSchema>) {
  assertCan(ctx, "payroll.configure");
  let params: unknown;
  try {
    params = JSON.parse(input.parameters);
  } catch {
    throw new DomainError("Parameters must be valid JSON.");
  }
  const parsed = PARAM_SCHEMAS[input.code].safeParse(params);
  if (!parsed.success) throw new DomainError(`Invalid ${input.code} parameters: ${parsed.error.issues[0].path.join(".")} — ${parsed.error.issues[0].message}`);
  return db.$transaction(async (tx) => {
    const rule = await tx.statutoryRule.findUniqueOrThrow({ where: { code: input.code } });
    const later = await tx.statutoryRuleVersion.findFirst({ where: { ruleId: rule.id, effectiveFrom: { gte: toDbDate(input.effectiveFrom) } } });
    if (later) throw new DomainError(`A version effective on/after ${input.effectiveFrom} already exists. New versions must start after the latest one.`);
    // Close the currently open version the day before the new one starts.
    await tx.statutoryRuleVersion.updateMany({ where: { ruleId: rule.id, effectiveTo: null }, data: { effectiveTo: toDbDate(addDaysISO(input.effectiveFrom, -1)) } });
    const v = await tx.statutoryRuleVersion.create({
      data: { ruleId: rule.id, version: input.version, effectiveFrom: toDbDate(input.effectiveFrom), parameters: parsed.data as Prisma.InputJsonValue, sourceReference: input.sourceReference, notes: input.notes, createdById: ctx.userId },
    });
    await audit(tx, ctx, { category: "SYSTEM", action: "STATUTORY_VERSION_CREATED", entityType: "StatutoryRuleVersion", entityId: v.id, summary: `Created ${input.code} rule version ${input.version} effective ${input.effectiveFrom}`, changes: { parameters: parsed.data, source: input.sourceReference }, raw: true });
    return v;
  });
}

export async function verifyRuleVersion(ctx: AuthContext, id: string) {
  assertCan(ctx, "payroll.configure");
  const v = await db.statutoryRuleVersion.update({ where: { id }, data: { isVerified: true } });
  await audit(db, ctx, { category: "SYSTEM", action: "STATUTORY_VERSION_VERIFIED", entityType: "StatutoryRuleVersion", entityId: id, summary: `Marked statutory version ${v.version} as verified against official sources` });
}

// ─────────────────────────── Components & salary structures ───────────────────────────

export async function saveSalaryComponent(ctx: AuthContext, input: z.infer<typeof salaryComponentSchema>) {
  assertCan(ctx, "payroll.configure");
  const { id, ...data } = input;
  if (id) {
    const existing = await db.salaryComponent.findUniqueOrThrow({ where: { id } });
    if (existing.isSystem) throw new DomainError("System components cannot be edited.");
  }
  const c = id ? await db.salaryComponent.update({ where: { id }, data }) : await db.salaryComponent.create({ data });
  await audit(db, ctx, { category: "SYSTEM", action: id ? "COMPONENT_UPDATED" : "COMPONENT_CREATED", entityType: "SalaryComponent", entityId: c.id, summary: `${id ? "Updated" : "Created"} salary component ${c.code}`, changes: data, raw: true });
  return c;
}

export async function getSalaryHistory(ctx: AuthContext, employeeId: string) {
  if (!can(ctx, "payroll.view") && !can(ctx, "salary.manage")) throw new ForbiddenError();
  return db.salaryStructure.findMany({
    where: { employeeId },
    orderBy: { effectiveFrom: "desc" },
    include: { items: { include: { component: { select: { code: true, name: true } } } } },
  });
}

export async function saveSalaryStructure(ctx: AuthContext, input: z.infer<typeof salaryStructureSchema>) {
  assertCan(ctx, "salary.manage");
  if (input.employeeId === ctx.employeeId) throw new ForbiddenError("You cannot change your own salary.");
  const componentIds = input.items.map((i) => i.componentId);
  if (new Set(componentIds).size !== componentIds.length) throw new DomainError("Each component may appear only once.");
  return db.$transaction(async (tx) => {
    const comps = await tx.salaryComponent.findMany({ where: { id: { in: componentIds } } });
    if (comps.some((c) => c.category === "BASIC" || !c.isActive)) throw new DomainError("Invalid component in salary structure.");
    const locked = await tx.payrollItem.findFirst({
      where: { employeeId: input.employeeId, run: { status: { in: FINAL_STATUSES }, period: { endDate: { gte: toDbDate(input.effectiveFrom) } } } },
    });
    if (locked) throw new DomainError("A finalised payroll already covers this effective date. Choose a later date or reverse that payroll first.");
    const exists = await tx.salaryStructure.findUnique({ where: { employeeId_effectiveFrom: { employeeId: input.employeeId, effectiveFrom: toDbDate(input.effectiveFrom) } } });
    if (exists) throw new DomainError("A salary structure already starts on this date.");
    await tx.salaryStructure.updateMany({
      where: { employeeId: input.employeeId, effectiveFrom: { lt: toDbDate(input.effectiveFrom) }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: toDbDate(input.effectiveFrom) } }] },
      data: { effectiveTo: toDbDate(addDaysISO(input.effectiveFrom, -1)) },
    });
    const s = await tx.salaryStructure.create({
      data: {
        employeeId: input.employeeId,
        effectiveFrom: toDbDate(input.effectiveFrom),
        basicSalary: input.basicSalary.toFixed(2),
        reason: input.reason,
        createdById: ctx.userId,
        items: { create: input.items.map((i) => ({ componentId: i.componentId, amount: i.amount.toFixed(2) })) },
      },
    });
    await audit(tx, ctx, { category: "WORKFLOW", action: "SALARY_STRUCTURE_CREATED", entityType: "Employee", entityId: input.employeeId, summary: `New salary structure effective ${input.effectiveFrom}: ${input.reason}` });
    return s;
  });
}

// ─────────────────────────── Periods & variable items ───────────────────────────

export async function openPeriod(ctx: AuthContext, year: number, month: number) {
  assertCan(ctx, "payroll.process");
  const settings = await getSetting("payroll");
  const { start, end } = monthBounds(year, month);
  const payDay = Math.min(settings.payDayOfMonth, Number(end.slice(8, 10)));
  const p = await db.payrollPeriod.create({
    data: { year, month, startDate: toDbDate(start), endDate: toDbDate(end), payDate: toDbDate(`${start.slice(0, 8)}${String(payDay).padStart(2, "0")}`) },
  });
  await audit(db, ctx, { category: "WORKFLOW", action: "PAYROLL_PERIOD_OPENED", entityType: "PayrollPeriod", entityId: p.id, summary: `Opened payroll period ${year}-${String(month).padStart(2, "0")}` });
  return p;
}

export async function listPeriods() {
  return db.payrollPeriod.findMany({
    orderBy: [{ year: "desc" }, { month: "desc" }],
    include: { runs: { orderBy: { runNumber: "asc" }, select: { id: true, runNumber: true, type: true, status: true, totalNet: true, employeeCount: true } }, _count: { select: { variableItems: true } } },
  });
}

export async function saveVariableItem(ctx: AuthContext, input: z.infer<typeof variableItemSchema>) {
  assertCan(ctx, "payroll.process");
  const period = await db.payrollPeriod.findUniqueOrThrow({ where: { id: input.periodId }, include: { runs: { where: { status: { not: "REVERSED" }, type: "REGULAR" } } } });
  if (period.status !== "OPEN") throw new DomainError("This period is closed.");
  if (period.runs.some((r) => r.status !== "DRAFT")) throw new DomainError("The payroll for this period has been submitted. Return it to draft first.");
  const comp = await db.salaryComponent.findUniqueOrThrow({ where: { id: input.componentId } });
  if (comp.category === "BASIC" || !comp.isActive) throw new DomainError("This component cannot be used as a one-off item.");
  const item = await db.payrollVariableItem.create({ data: { ...input, amount: input.amount.toFixed(2), createdById: ctx.userId } });
  await audit(db, ctx, { category: "WORKFLOW", action: "PAYROLL_ITEM_ADDED", entityType: "PayrollPeriod", entityId: input.periodId, summary: `Added one-off ${comp.code} for employee ${input.employeeId}` });
  return item;
}

export async function deleteVariableItem(ctx: AuthContext, id: string) {
  assertCan(ctx, "payroll.process");
  const item = await db.payrollVariableItem.findUniqueOrThrow({ where: { id }, include: { period: { include: { runs: { where: { status: { not: "REVERSED" }, type: "REGULAR" } } } } } });
  if (item.period.runs.some((r) => r.status !== "DRAFT")) throw new DomainError("The payroll for this period has been submitted.");
  await db.payrollVariableItem.delete({ where: { id } });
  await audit(db, ctx, { category: "WORKFLOW", action: "PAYROLL_ITEM_REMOVED", entityType: "PayrollPeriod", entityId: item.periodId, summary: "Removed one-off payroll item" });
}

// ─────────────────────────── Run calculation ───────────────────────────

const DEFAULT_FLAGS: ComponentFlags = { epfApplicable: true, socsoApplicable: true, eisApplicable: true, taxable: true, isAdditionalRemuneration: false };

function flagsOf(c: { epfApplicable: boolean; socsoApplicable: boolean; eisApplicable: boolean; taxable: boolean; isAdditionalRemuneration: boolean } | null | undefined): ComponentFlags {
  return c ? { epfApplicable: c.epfApplicable, socsoApplicable: c.socsoApplicable, eisApplicable: c.eisApplicable, taxable: c.taxable, isAdditionalRemuneration: c.isAdditionalRemuneration } : DEFAULT_FLAGS;
}

type YtdCalc = { wages?: { taxableNormalSen?: number; taxableAdditionalSen?: number }; epf?: { employeeSen?: number }; pcb?: { totalSen?: number }; zakatSen?: number };

async function yearToDate(tx: Tx, employeeId: string, year: number, month: number) {
  const items = await tx.payrollItem.findMany({
    where: { employeeId, run: { status: { in: FINAL_STATUSES }, type: { in: ["REGULAR", "ADJUSTMENT"] }, period: { year, month: { lt: month } } } },
    select: { calculation: true },
  });
  const ytd = { normalTaxableSen: 0, additionalTaxableSen: 0, epfSen: 0, pcbSen: 0, zakatSen: 0 };
  // Figures processed outside this system (previous payroll system or previous employer's TP3).
  const openings = await tx.payrollYtdOpening.findMany({ where: { employeeId, year, throughMonth: { lt: month } } });
  for (const o of openings) {
    ytd.normalTaxableSen += toSen(o.normalRemuneration);
    ytd.additionalTaxableSen += toSen(o.additionalRemuneration);
    ytd.epfSen += toSen(o.epfEmployee);
    ytd.pcbSen += toSen(o.pcb);
    ytd.zakatSen += toSen(o.zakat);
  }
  for (const i of items) {
    const c = i.calculation as YtdCalc;
    ytd.normalTaxableSen += c.wages?.taxableNormalSen ?? 0;
    ytd.additionalTaxableSen += c.wages?.taxableAdditionalSen ?? 0;
    ytd.epfSen += c.epf?.employeeSen ?? 0;
    ytd.pcbSen += c.pcb?.totalSen ?? 0;
    ytd.zakatSen += c.zakatSen ?? 0;
  }
  return ytd;
}

async function calculateEmployees(tx: Tx, runId: string) {
  const run = await tx.payrollRun.findUniqueOrThrow({ where: { id: runId }, include: { period: true } });
  const period = run.period;
  const start = fromDbDate(period.startDate);
  const end = fromDbDate(period.endDate);
  const settings = await getSetting("payroll", tx);
  const epf = await activeRuleVersion("EPF", end, tx);
  const socso = await activeRuleVersion("SOCSO", end, tx);
  const eis = await activeRuleVersion("EIS", end, tx);
  const pcb = await activeRuleVersion("PCB", end, tx);
  const rules = { epf, socso, eis, pcb };
  const unverified = Object.values(rules).filter((r) => !r.isVerified).map((r) => r.version);

  const components = await tx.salaryComponent.findMany();
  const byCode = new Map(components.map((c) => [c.code, c]));
  const basicFlags = flagsOf(byCode.get("BASIC"));
  const otFlags = flagsOf(byCode.get("OT"));

  const employees = await tx.employee.findMany({
    where: { deletedAt: null, joinDate: { lte: period.endDate }, OR: [{ exitDate: null }, { exitDate: { gte: period.startDate } }] },
    include: {
      department: { select: { name: true } },
      position: { select: { title: true } },
      bankAccounts: { where: { isPrimary: true }, select: { bankName: true, accountLast4: true } },
      salaryStructures: { where: { effectiveFrom: { lte: period.endDate } }, orderBy: { effectiveFrom: "desc" }, take: 1, include: { items: { include: { component: true } } } },
    },
    orderBy: { employeeNo: "asc" },
  });

  const skipped: string[] = [];
  const totals = { gross: 0, deductions: 0, net: 0, employer: 0, count: 0 };
  const daysInPeriod = daysBetweenInclusive(start, end);

  for (const e of employees) {
    const structure = e.salaryStructures[0];
    if (!structure) {
      skipped.push(`${e.employeeNo} ${e.firstName} ${e.lastName}: no salary structure`);
      continue;
    }
    const empStart = fromDbDate(e.joinDate) > start ? fromDbDate(e.joinDate) : start;
    const empEnd = e.exitDate && fromDbDate(e.exitDate) < end ? fromDbDate(e.exitDate) : end;
    const daysEmployed = daysBetweenInclusive(empStart, empEnd);

    // Unpaid leave within the period
    const unpaid = await tx.leaveRequest.findMany({
      where: { employeeId: e.id, status: "APPROVED", leaveType: { isPaid: false }, startDate: { lte: period.endDate }, endDate: { gte: period.startDate } },
      include: { leaveType: true },
    });
    let unpaidDays = 0;
    for (const l of unpaid) {
      const s = fromDbDate(l.startDate) < empStart ? empStart : fromDbDate(l.startDate);
      const en = fromDbDate(l.endDate) > empEnd ? empEnd : fromDbDate(l.endDate);
      if (s > en) continue;
      unpaidDays += (await countLeaveDays(e.id, l.leaveType, s, en, l.dayPortion, tx)).days;
    }
    const absentDays = await tx.attendanceRecord.count({ where: { employeeId: e.id, status: "ABSENT", workDate: { gte: toDbDate(empStart), lte: toDbDate(empEnd) } } });
    const overtime = await tx.overtimeRecord.findMany({ where: { employeeId: e.id, status: "APPROVED", payrollRunId: null, workDate: { lte: period.endDate } } });
    const variable = await tx.payrollVariableItem.findMany({ where: { periodId: period.id, employeeId: e.id }, include: { component: true } });
    const ytd = await yearToDate(tx, e.id, period.year, period.month);

    const fixedItems: PayItemInput[] = structure.items.map((i) => ({ code: i.component.code, name: i.component.name, category: i.component.category, type: i.component.type, amountSen: toSen(i.amount), ...flagsOf(i.component) }));
    const variableItems: PayItemInput[] = variable.map((v) => ({ code: v.component.code, name: v.note ? `${v.component.name} — ${v.note}` : v.component.name, category: v.component.category, type: v.component.type, amountSen: toSen(v.amount), ...flagsOf(v.component) }));

    const input: PayrollInput = {
      year: period.year,
      month: period.month,
      calendarDaysInPeriod: daysInPeriod,
      calendarDaysEmployed: daysEmployed,
      basicSalarySen: toSen(structure.basicSalary),
      basicFlags,
      fixedItems,
      variableItems,
      unpaidLeaveDays: unpaidDays,
      absentDays,
      overtime: overtime.map((o) => ({ minutes: o.minutes, multiplier: Number(o.rateMultiplier), dayType: o.dayType })),
      overtimeFlags: otFlags,
      settings: { dailyRateDivisor: settings.dailyRateDivisor, normalHoursPerDay: settings.normalHoursPerDay, deductAbsence: settings.deductAbsence },
      person: {
        age: ageAt(fromDbDate(e.dateOfBirth), end),
        citizenship: e.citizenship,
        taxResident: e.taxResident,
        taxCategory: taxCategoryFor(e.maritalStatus, e.spouseWorking),
        childReliefSen: Number(e.childReliefAmount) > 0 ? toSen(e.childReliefAmount) : e.childrenCount * pcb.params.reliefs.childSen,
        disabledSelf: e.disabledSelf,
        disabledSpouse: e.disabledSpouse,
        zakatMonthlySen: toSen(e.zakatMonthly),
        epfEmployeeRateBpsOverride: e.epfEmployeeRateOverride === null ? null : Math.round(Number(e.epfEmployeeRateOverride) * 100),
        eisExempt: e.eisExempt,
      },
      ytd,
      rules,
    };
    const result: PayrollResult = calculatePayroll(input);
    if (unverified.length) result.warnings.push(`Statutory version(s) not yet verified: ${unverified.join(", ")}`);

    const snapshot = {
      employeeNo: e.employeeNo,
      name: `${e.firstName} ${e.lastName}`,
      department: e.department?.name ?? null,
      position: e.position?.title ?? null,
      icLast4: e.icNumberLast4,
      epfNumber: e.epfNumber,
      socsoNumber: e.socsoNumber,
      taxNumberLast4: e.taxNumberLast4,
      bank: e.bankAccounts[0] ? `${e.bankAccounts[0].bankName} ••••${e.bankAccounts[0].accountLast4}` : null,
      citizenship: e.citizenship,
      maritalStatus: e.maritalStatus,
      taxCategory: input.person.taxCategory,
      age: input.person.age,
      joinDate: fromDbDate(e.joinDate),
      exitDate: e.exitDate ? fromDbDate(e.exitDate) : null,
      salaryStructureId: structure.id,
    };
    const calculation = { ...result, inputs: { unpaidLeaveDays: unpaidDays, absentDays, daysEmployed, daysInPeriod, ytd, overtimeIds: overtime.map((o) => o.id) }, ruleVersions: { epf: epf.version, socso: socso.version, eis: eis.version, pcb: pcb.version } };

    const dec = senToDecimalString;
    const item = await tx.payrollItem.create({
      data: {
        runId,
        employeeId: e.id,
        snapshot: snapshot as Prisma.InputJsonValue,
        calculation: calculation as unknown as Prisma.InputJsonValue,
        basicSalary: dec(result.basicSalarySen),
        grossEarnings: dec(result.grossSen),
        totalDeductions: dec(result.totalDeductionsSen),
        netPay: dec(result.netSen),
        employeeEpf: dec(result.epf.employeeSen),
        employeeSocso: dec(result.socso.employeeSen),
        employeeEis: dec(result.eis.employeeSen),
        pcb: dec(result.pcb.totalSen),
        zakat: dec(result.zakatSen),
        employerEpf: dec(result.epf.employerSen),
        employerSocso: dec(result.socso.employerSen),
        employerEis: dec(result.eis.employerSen),
        workingDays: String(daysEmployed),
        unpaidLeaveDays: unpaidDays.toFixed(1),
        absentDays: absentDays.toFixed(1),
        overtimeHours: result.overtimeHours.toFixed(2),
        earnings: {
          create: result.earnings.map((x) => ({
            componentCode: x.code,
            name: x.name,
            category: x.category,
            amount: dec(x.amountSen),
            quantity: x.quantity != null ? x.quantity.toFixed(2) : null,
            rate: x.rate != null ? x.rate.toFixed(4) : null,
            epfApplicable: x.epfApplicable,
            socsoApplicable: x.socsoApplicable,
            eisApplicable: x.eisApplicable,
            taxable: x.taxable,
            isAdditionalRemuneration: x.isAdditionalRemuneration,
          })),
        },
        deductions: { create: result.deductions.map((d) => ({ kind: d.kind, code: d.code, name: d.name, amount: dec(d.amountSen), ruleVersionId: d.ruleVersionId ?? null })) },
      },
    });
    void item;
    totals.gross += result.grossSen;
    totals.deductions += result.totalDeductionsSen;
    totals.net += result.netSen;
    totals.employer += result.employerCostSen;
    totals.count += 1;
  }

  await tx.payrollRun.update({
    where: { id: runId },
    data: {
      totalGross: senToDecimalString(totals.gross),
      totalDeductions: senToDecimalString(totals.deductions),
      totalNet: senToDecimalString(totals.net),
      totalEmployerCost: senToDecimalString(totals.employer),
      employeeCount: totals.count,
      calculatedAt: new Date(),
      notes: skipped.length ? `Skipped: ${skipped.join("; ")}` : null,
    },
  });
  return { ...totals, skipped };
}

export async function createRun(ctx: AuthContext, periodId: string) {
  assertCan(ctx, "payroll.process");
  return db.$transaction(
    async (tx) => {
      const period = await tx.payrollPeriod.findUnique({ where: { id: periodId } });
      if (!period) throw new NotFoundError("Payroll period");
      if (period.status !== "OPEN") throw new DomainError("This period is closed.");
      const live = await tx.payrollRun.findFirst({ where: { periodId, type: "REGULAR", status: { not: "REVERSED" } } });
      if (live) throw new DomainError("A payroll run already exists for this period.");
      const last = await tx.payrollRun.findFirst({ where: { periodId }, orderBy: { runNumber: "desc" } });
      const run = await tx.payrollRun.create({ data: { periodId, runNumber: (last?.runNumber ?? 0) + 1, type: "REGULAR", status: "DRAFT", calculatedById: ctx.userId } });
      const totals = await calculateEmployees(tx, run.id);
      await audit(tx, ctx, { category: "WORKFLOW", action: "PAYROLL_RUN_CREATED", entityType: "PayrollRun", entityId: run.id, summary: `Calculated payroll ${period.year}-${String(period.month).padStart(2, "0")} run #${run.runNumber} for ${totals.count} employee(s)` });
      return run;
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}

export async function recalculateRun(ctx: AuthContext, runId: string) {
  assertCan(ctx, "payroll.process");
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`UPDATE payroll_runs SET id = id WHERE id = ${runId}`; // take the write lock first (like FOR UPDATE)
      const run = await tx.payrollRun.findUnique({ where: { id: runId } });
      if (!run) throw new NotFoundError("Payroll run");
      if (run.status !== "DRAFT" || run.type !== "REGULAR") throw new DomainError("Only draft payroll runs can be recalculated.");
      await tx.payrollItem.deleteMany({ where: { runId } });
      const totals = await calculateEmployees(tx, runId);
      await tx.payrollRun.update({ where: { id: runId }, data: { calculatedById: ctx.userId } });
      await audit(tx, ctx, { category: "WORKFLOW", action: "PAYROLL_RUN_RECALCULATED", entityType: "PayrollRun", entityId: runId, summary: `Recalculated payroll run for ${totals.count} employee(s)` });
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}

// ─────────────────────────── Year-to-date opening balances ───────────────────────────

export async function listYtdOpenings(ctx: AuthContext, year: number) {
  assertCan(ctx, "payroll.view");
  return db.payrollYtdOpening.findMany({
    where: { year },
    orderBy: [{ employee: { employeeNo: "asc" } }, { source: "asc" }],
    include: { employee: { select: { id: true, employeeNo: true, firstName: true, lastName: true } } },
  });
}

/**
 * Record figures for the year that were paid outside this system. They feed the PCB
 * computerised method (Y, K, X, Z) for later months. Changing them after a later month has
 * been finalised would make that month's PCB inconsistent, so it is refused.
 */
export async function saveYtdOpening(ctx: AuthContext, input: z.infer<typeof ytdOpeningSchema>) {
  assertCan(ctx, "payroll.process");
  return db.$transaction(async (tx) => {
    const emp = await tx.employee.findFirst({ where: { id: input.employeeId, deletedAt: null }, select: { employeeNo: true } });
    if (!emp) throw new NotFoundError("Employee");
    const finalised = await tx.payrollItem.count({
      where: { employeeId: input.employeeId, run: { status: { in: FINAL_STATUSES }, type: "REGULAR", period: { year: input.year, month: { gt: input.throughMonth } } } },
    });
    if (finalised) throw new DomainError("Payroll has already been finalised after this month for this employee — opening balances can no longer change.");
    const data = {
      throughMonth: input.throughMonth,
      normalRemuneration: input.normalRemuneration.toFixed(2),
      additionalRemuneration: input.additionalRemuneration.toFixed(2),
      epfEmployee: input.epfEmployee.toFixed(2),
      pcb: input.pcb.toFixed(2),
      zakat: input.zakat.toFixed(2),
      note: input.note ?? null,
    };
    const row = await tx.payrollYtdOpening.upsert({
      where: { employeeId_year_source: { employeeId: input.employeeId, year: input.year, source: input.source } },
      create: { employeeId: input.employeeId, year: input.year, source: input.source, ...data, createdById: ctx.userId },
      update: data,
    });
    await audit(tx, ctx, { category: "DATA", action: "PAYROLL_YTD_OPENING_SAVED", entityType: "PayrollYtdOpening", entityId: row.id, summary: `Saved ${input.source === "PREVIOUS_EMPLOYER" ? "previous-employer (TP3)" : "pre-go-live"} YTD figures for ${emp.employeeNo}, ${input.year} through month ${input.throughMonth}` });
    return row;
  });
}

export async function deleteYtdOpening(ctx: AuthContext, id: string) {
  assertCan(ctx, "payroll.process");
  const row = await db.payrollYtdOpening.findUniqueOrThrow({ where: { id } });
  const finalised = await db.payrollItem.count({ where: { employeeId: row.employeeId, run: { status: { in: FINAL_STATUSES }, type: "REGULAR", period: { year: row.year, month: { gt: row.throughMonth } } } } });
  if (finalised) throw new DomainError("Payroll has already been finalised using these figures.");
  await db.payrollYtdOpening.delete({ where: { id } });
  await audit(db, ctx, { category: "DATA", action: "PAYROLL_YTD_OPENING_DELETED", entityType: "PayrollYtdOpening", entityId: id, summary: `Deleted YTD opening for ${row.year}` });
}

// ─────────────────────────── Workflow ───────────────────────────

async function lockRun(tx: Tx, runId: string) {
  await tx.$executeRaw`UPDATE payroll_runs SET id = id WHERE id = ${runId}`; // take the write lock first (like FOR UPDATE)
  const run = await tx.payrollRun.findUnique({ where: { id: runId }, include: { period: true } });
  if (!run) throw new NotFoundError("Payroll run");
  return run;
}

function periodLabel(p: { year: number; month: number }) {
  return `${p.year}-${String(p.month).padStart(2, "0")}`;
}

export async function submitRun(ctx: AuthContext, runId: string) {
  assertCan(ctx, "payroll.process");
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, runId);
    if (run.status !== "DRAFT") throw new DomainError("Only draft runs can be submitted.");
    if (run.employeeCount === 0) throw new DomainError("This run has no employees.");
    await tx.payrollRun.update({ where: { id: runId }, data: { status: "PENDING_APPROVAL", submittedAt: new Date(), submittedById: ctx.userId } });
    await notify(tx, await userIdsWithPermission(tx, "payroll.approve", ctx.userId), { type: "PAYROLL_SUBMITTED", title: "Payroll awaiting approval", body: `Payroll ${periodLabel(run.period)} run #${run.runNumber} was submitted for approval.`, link: `/payroll/runs/${runId}` });
    await audit(tx, ctx, { category: "WORKFLOW", action: "PAYROLL_SUBMITTED", entityType: "PayrollRun", entityId: runId, summary: `Submitted payroll ${periodLabel(run.period)} #${run.runNumber} for approval` });
  });
}

export async function returnRun(ctx: AuthContext, runId: string, note: string | null) {
  assertCan(ctx, "payroll.approve");
  if (!note) throw new DomainError("Please explain what needs to change.");
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, runId);
    if (run.status !== "PENDING_APPROVAL") throw new DomainError("Only runs pending approval can be returned.");
    await tx.payrollRun.update({ where: { id: runId }, data: { status: "DRAFT", submittedAt: null, submittedById: null } });
    await notify(tx, [run.submittedById], { type: "PAYROLL_SUBMITTED", title: "Payroll returned for changes", body: note, link: `/payroll/runs/${runId}` });
    await audit(tx, ctx, { category: "WORKFLOW", action: "PAYROLL_RETURNED", entityType: "PayrollRun", entityId: runId, summary: `Returned payroll ${periodLabel(run.period)} to draft: ${note}`, raw: true });
  });
}

/** Approve (maker-checker), publish payslips, attach overtime. */
export async function approveRun(ctx: AuthContext, runId: string) {
  assertCan(ctx, "payroll.approve");
  const settings = await getSetting("payroll");
  return db.$transaction(
    async (tx) => {
      const run = await lockRun(tx, runId);
      if (run.status !== "PENDING_APPROVAL") throw new DomainError("Only runs pending approval can be approved.");
      if (settings.requireDifferentApprover && (run.submittedById === ctx.userId || run.calculatedById === ctx.userId)) {
        throw new ForbiddenError("Segregation of duties: the person who prepared or submitted a payroll cannot approve it.");
      }
      const items = await tx.payrollItem.findMany({ where: { runId }, select: { id: true, employeeId: true, calculation: true, snapshot: true } });
      await tx.payrollRun.update({ where: { id: runId }, data: { status: "APPROVED", approvedAt: new Date(), approvedById: ctx.userId } });
      for (const i of items) {
        const calc = i.calculation as { inputs?: { overtimeIds?: string[] } };
        const ids = calc.inputs?.overtimeIds ?? [];
        if (ids.length) await tx.overtimeRecord.updateMany({ where: { id: { in: ids }, payrollRunId: null }, data: { payrollRunId: runId } });
        const snap = i.snapshot as { employeeNo: string };
        await tx.payslip.create({ data: { payrollItemId: i.id, employeeId: i.employeeId, payslipNo: `PS-${run.period.year}${String(run.period.month).padStart(2, "0")}-${snap.employeeNo}-${run.runNumber}` } });
        await notify(tx, [await userIdOfEmployee(tx, i.employeeId)], { type: "PAYSLIP_PUBLISHED", title: "Your payslip is ready", body: `Your payslip for ${periodLabel(run.period)} has been published.`, link: "/payslips" });
      }
      await notify(tx, [run.submittedById, run.calculatedById], { type: "PAYROLL_COMPLETED", title: "Payroll approved", body: `Payroll ${periodLabel(run.period)} run #${run.runNumber} was approved and payslips were published.`, link: `/payroll/runs/${runId}` });
      await audit(tx, ctx, { category: "WORKFLOW", action: "PAYROLL_APPROVED", entityType: "PayrollRun", entityId: runId, summary: `Approved payroll ${periodLabel(run.period)} #${run.runNumber}; ${items.length} payslip(s) published` });
    },
    { timeout: 60_000 },
  );
}

export async function markRunPaid(ctx: AuthContext, runId: string) {
  assertCan(ctx, "payroll.approve");
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, runId);
    if (run.status !== "APPROVED") throw new DomainError("Only approved runs can be marked as paid.");
    await tx.payrollRun.update({ where: { id: runId }, data: { status: "PAID", paidAt: new Date() } });
    await tx.overtimeRecord.updateMany({ where: { payrollRunId: runId, status: "APPROVED" }, data: { status: "PAID" } });
    await audit(tx, ctx, { category: "WORKFLOW", action: "PAYROLL_PAID", entityType: "PayrollRun", entityId: runId, summary: `Recorded payment of payroll ${periodLabel(run.period)} #${run.runNumber} (salary transfer executed outside the system)` });
  });
}

export async function lockPayrollRun(ctx: AuthContext, runId: string) {
  assertCan(ctx, "payroll.approve");
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, runId);
    if (run.status !== "PAID") throw new DomainError("Only paid runs can be locked.");
    await tx.payrollRun.update({ where: { id: runId }, data: { status: "LOCKED", lockedAt: new Date() } });
    await tx.payrollPeriod.update({ where: { id: run.periodId }, data: { status: "CLOSED" } });
    await audit(tx, ctx, { category: "WORKFLOW", action: "PAYROLL_LOCKED", entityType: "PayrollRun", entityId: runId, summary: `Locked payroll ${periodLabel(run.period)} #${run.runNumber}; period closed` });
  });
}

/**
 * Reverse a finalised run. Nothing is edited in place: a REVERSAL run with negated amounts is
 * created, the original is marked REVERSED, overtime is released, and the period is reopened so
 * a corrected run can be calculated. Original payslips remain for audit.
 */
export async function reverseRun(ctx: AuthContext, runId: string, reason: string) {
  assertCan(ctx, "payroll.approve");
  return db.$transaction(
    async (tx) => {
      const run = await lockRun(tx, runId);
      if (!FINAL_STATUSES.includes(run.status) || run.type !== "REGULAR") throw new DomainError("Only approved, paid or locked regular runs can be reversed.");
      const later = await tx.payrollRun.findFirst({ where: { type: "REGULAR", status: { in: FINAL_STATUSES }, period: { OR: [{ year: { gt: run.period.year } }, { year: run.period.year, month: { gt: run.period.month } }] } } });
      if (later) throw new DomainError("A later period has already been finalised. Correct this payroll through an adjustment in the current period instead.");
      const last = await tx.payrollRun.findFirst({ where: { periodId: run.periodId }, orderBy: { runNumber: "desc" } });
      const reversal = await tx.payrollRun.create({
        data: {
          periodId: run.periodId,
          runNumber: (last?.runNumber ?? 0) + 1,
          type: "REVERSAL",
          status: "LOCKED",
          reversalOfId: run.id,
          totalGross: (-Number(run.totalGross)).toFixed(2),
          totalDeductions: (-Number(run.totalDeductions)).toFixed(2),
          totalNet: (-Number(run.totalNet)).toFixed(2),
          totalEmployerCost: (-Number(run.totalEmployerCost)).toFixed(2),
          employeeCount: run.employeeCount,
          notes: `Reversal of run #${run.runNumber}: ${reason}`,
          calculatedAt: new Date(),
          calculatedById: ctx.userId,
          approvedAt: new Date(),
          approvedById: ctx.userId,
          lockedAt: new Date(),
        },
      });
      const items = await tx.payrollItem.findMany({ where: { runId }, include: { earnings: true, deductions: true } });
      const neg = (d: Prisma.Decimal) => (-Number(d)).toFixed(2);
      for (const i of items) {
        await tx.payrollItem.create({
          data: {
            runId: reversal.id,
            employeeId: i.employeeId,
            snapshot: i.snapshot as Prisma.InputJsonValue,
            calculation: { reversalOf: i.id, reason } as Prisma.InputJsonValue,
            basicSalary: neg(i.basicSalary),
            grossEarnings: neg(i.grossEarnings),
            totalDeductions: neg(i.totalDeductions),
            netPay: neg(i.netPay),
            employeeEpf: neg(i.employeeEpf),
            employeeSocso: neg(i.employeeSocso),
            employeeEis: neg(i.employeeEis),
            pcb: neg(i.pcb),
            zakat: neg(i.zakat),
            employerEpf: neg(i.employerEpf),
            employerSocso: neg(i.employerSocso),
            employerEis: neg(i.employerEis),
            earnings: { create: i.earnings.map((x) => ({ componentCode: x.componentCode, name: x.name, category: x.category, amount: neg(x.amount), epfApplicable: x.epfApplicable, socsoApplicable: x.socsoApplicable, eisApplicable: x.eisApplicable, taxable: x.taxable, isAdditionalRemuneration: x.isAdditionalRemuneration })) },
            deductions: { create: i.deductions.map((d) => ({ kind: d.kind, code: d.code, name: d.name, amount: neg(d.amount), ruleVersionId: d.ruleVersionId })) },
          },
        });
      }
      await tx.payrollRun.update({ where: { id: runId }, data: { status: "REVERSED", reversedAt: new Date() } });
      await tx.overtimeRecord.updateMany({ where: { payrollRunId: runId }, data: { payrollRunId: null, status: "APPROVED" } });
      await tx.payrollPeriod.update({ where: { id: run.periodId }, data: { status: "OPEN" } });
      await audit(tx, ctx, { category: "WORKFLOW", action: "PAYROLL_REVERSED", entityType: "PayrollRun", entityId: runId, summary: `Reversed payroll ${periodLabel(run.period)} #${run.runNumber} via reversal run #${reversal.runNumber}: ${reason}`, raw: true });
      await notify(tx, await userIdsWithPermission(tx, "payroll.process"), { type: "PAYROLL_COMPLETED", title: "Payroll reversed", body: `Payroll ${periodLabel(run.period)} #${run.runNumber} was reversed: ${reason}`, link: `/payroll/runs/${reversal.id}` });
      return reversal;
    },
    { timeout: 60_000 },
  );
}

// ─────────────────────────── Queries ───────────────────────────

export async function getRun(ctx: AuthContext, runId: string) {
  assertCan(ctx, "payroll.view");
  const run = await db.payrollRun.findUnique({
    where: { id: runId },
    include: { period: true, reversalOf: { select: { id: true, runNumber: true } }, reversedBy: { select: { id: true, runNumber: true } }, items: { orderBy: { employee: { employeeNo: "asc" } }, include: { employee: { select: { id: true, employeeNo: true } } } } },
  });
  if (!run) throw new NotFoundError("Payroll run");
  const userIds = [run.calculatedById, run.submittedById, run.approvedById].filter((x): x is string => !!x);
  const users = await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } });
  const name = (id: string | null) => users.find((u) => u.id === id)?.name ?? null;
  return { run, people: { calculatedBy: name(run.calculatedById), submittedBy: name(run.submittedById), approvedBy: name(run.approvedById) } };
}

/** Payslip detail: the employee themself (published only) or payroll viewers. */
export async function getPayslipDetail(ctx: AuthContext, payrollItemId: string) {
  const item = await db.payrollItem.findUnique({
    where: { id: payrollItemId },
    include: { run: { include: { period: true } }, earnings: true, deductions: true, payslip: true },
  });
  if (!item) throw new NotFoundError("Payslip");
  const isOwner = item.employeeId === ctx.employeeId;
  if (isOwner) {
    if (!can(ctx, "payslip.view.self")) throw new ForbiddenError();
    if (!item.payslip) throw new NotFoundError("Payslip");
    if (!item.payslip.firstViewedAt) await db.payslip.update({ where: { id: item.payslip.id }, data: { firstViewedAt: new Date() } });
  } else if (!can(ctx, "payroll.view")) {
    throw new NotFoundError("Payslip"); // do not reveal existence
  } else {
    await audit(db, ctx, { category: "SECURITY", action: "PAYSLIP_VIEWED", entityType: "PayrollItem", entityId: item.id, summary: `Viewed payslip of ${(item.snapshot as { name: string }).name}` });
  }
  return item;
}

export async function myPayslips(ctx: AuthContext) {
  if (!ctx.employeeId || !can(ctx, "payslip.view.self")) return [];
  return db.payslip.findMany({
    where: { employeeId: ctx.employeeId, payrollItem: { run: { type: "REGULAR" } } },
    orderBy: { publishedAt: "desc" },
    include: { payrollItem: { select: { id: true, netPay: true, grossEarnings: true, totalDeductions: true, run: { select: { status: true, runNumber: true, period: { select: { year: true, month: true, payDate: true } } } } } } },
  });
}

// ─────────────────────────── Reports ───────────────────────────

/** Statutory contributions for a period (input for KWSP / PERKESO / LHDN submissions — prepared, not filed). */
export async function contributionReport(ctx: AuthContext, periodId: string) {
  assertCan(ctx, "reports.payroll", "payroll.view");
  const run = await db.payrollRun.findFirst({ where: { periodId, type: "REGULAR", status: { in: FINAL_STATUSES } }, include: { period: true } });
  if (!run) return { run: null, rows: [] };
  const items = await db.payrollItem.findMany({ where: { runId: run.id }, orderBy: { employee: { employeeNo: "asc" } } });
  return {
    run,
    rows: items.map((i) => {
      const s = i.snapshot as { employeeNo: string; name: string; epfNumber: string | null; socsoNumber: string | null; icLast4: string | null; taxNumberLast4: string | null };
      const c = i.calculation as { wages?: { epfSen: number; socsoSen: number; eisSen: number } };
      return {
        employeeNo: s.employeeNo,
        name: s.name,
        epfNumber: s.epfNumber,
        socsoNumber: s.socsoNumber,
        icLast4: s.icLast4,
        epfWage: (c.wages?.epfSen ?? 0) / 100,
        socsoWage: (c.wages?.socsoSen ?? 0) / 100,
        employeeEpf: Number(i.employeeEpf),
        employerEpf: Number(i.employerEpf),
        employeeSocso: Number(i.employeeSocso),
        employerSocso: Number(i.employerSocso),
        employeeEis: Number(i.employeeEis),
        employerEis: Number(i.employerEis),
        pcb: Number(i.pcb),
        zakat: Number(i.zakat),
      };
    }),
  };
}

/** Annual remuneration per employee — basis for EA Form (Borang EA) and C.P.8D / Form E. */
export async function annualRemuneration(ctx: AuthContext, year: number, employeeId?: string) {
  if (employeeId && employeeId === ctx.employeeId) {
    if (!can(ctx, "payslip.view.self")) throw new ForbiddenError();
  } else assertCan(ctx, "reports.payroll", "payroll.view");
  const items = await db.payrollItem.findMany({
    where: { ...(employeeId ? { employeeId } : {}), run: { status: { in: FINAL_STATUSES }, type: { in: ["REGULAR", "ADJUSTMENT"] }, period: { year } } },
    include: { earnings: true, employee: { select: { id: true, employeeNo: true, firstName: true, lastName: true, icNumberLast4: true, taxNumberLast4: true, joinDate: true, exitDate: true, position: { select: { title: true } } } } },
  });
  const map = new Map<string, { employee: (typeof items)[number]["employee"]; gross: number; basic: number; allowances: number; overtime: number; bonus: number; others: number; epf: number; socso: number; eis: number; pcb: number; zakat: number; months: number }>();
  for (const i of items) {
    const r = map.get(i.employeeId) ?? { employee: i.employee, gross: 0, basic: 0, allowances: 0, overtime: 0, bonus: 0, others: 0, epf: 0, socso: 0, eis: 0, pcb: 0, zakat: 0, months: 0 };
    r.gross += Number(i.grossEarnings);
    for (const e of i.earnings) {
      const a = Number(e.amount);
      if (e.category === "BASIC" || e.category === "UNPAID_LEAVE") r.basic += a;
      else if (e.category === "OVERTIME") r.overtime += a;
      else if (e.category === "BONUS" || e.category === "INCENTIVE" || e.category === "COMMISSION") r.bonus += a;
      else if (e.category === "FIXED_ALLOWANCE" || e.category === "VARIABLE_ALLOWANCE") r.allowances += a;
      else r.others += a;
    }
    r.epf += Number(i.employeeEpf);
    r.socso += Number(i.employeeSocso);
    r.eis += Number(i.employeeEis);
    r.pcb += Number(i.pcb);
    r.zakat += Number(i.zakat);
    r.months += 1;
    map.set(i.employeeId, r);
  }
  return [...map.values()].sort((a, b) => a.employee.employeeNo.localeCompare(b.employee.employeeNo));
}
