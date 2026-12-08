import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { ForbiddenError } from "@/lib/errors";
import { approveRun, createRun, lockPayrollRun, markRunPaid, recalculateRun, reverseRun, saveVariableItem, saveYtdOpening, submitRun } from "@/server/services/payroll";
import { as, employeeIdOf, USERS } from "./helpers";

const sum = (xs: { toString(): string }[]) => Math.round(xs.reduce((a: number, x) => a + Number(x), 0) * 100) / 100;

describe("payroll processing", () => {
  it("calculates, enforces maker-checker, publishes payslips, and reverses without editing history", async () => {
    const maker = await as(USERS.hrExec);
    const checker = await as(USERS.hrAdmin);
    const period = await db.payrollPeriod.findFirstOrThrow({ where: { status: "OPEN" }, orderBy: [{ year: "desc" }, { month: "desc" }] });

    // A one-off incentive for a taxable earner (RM5,200 basic) — becomes additional remuneration for PCB.
    // (Factory operators on ~RM2k fall under the RM400 rebate threshold, so their PCB stays zero.)
    const incentive = await db.salaryComponent.findUniqueOrThrow({ where: { code: "INCENTIVE" } });
    const empId = await employeeIdOf(USERS.accountant);
    await saveVariableItem(maker, { periodId: period.id, employeeId: empId, componentId: incentive.id, amount: 5000, note: "Top performer award" });

    const run = await createRun(maker, period.id);
    await expect(createRun(maker, period.id)).rejects.toThrow(/already exists/);

    const fresh = await db.payrollRun.findUniqueOrThrow({ where: { id: run.id }, include: { items: true } });
    expect(fresh.status).toBe("DRAFT");
    expect(fresh.employeeCount).toBe(fresh.items.length);
    expect(Number(fresh.totalNet)).toBeCloseTo(sum(fresh.items.map((i) => i.netPay)), 2);
    expect(Number(fresh.totalGross)).toBeCloseTo(sum(fresh.items.map((i) => i.grossEarnings)), 2);
    for (const i of fresh.items) {
      expect(Number(i.grossEarnings) - Number(i.totalDeductions)).toBeCloseTo(Number(i.netPay), 2);
    }

    // Snapshot & calculation trace each item to the statutory versions used.
    const mine = fresh.items.find((i) => i.employeeId === empId)!;
    const calc = mine.calculation as { ruleVersions: Record<string, string>; warnings: string[]; pcb: { additionalSen: number } };
    expect(calc.ruleVersions).toMatchObject({ epf: expect.any(String), socso: expect.any(String), eis: expect.any(String), pcb: expect.any(String) });
    expect(calc.warnings.join(" ")).toMatch(/not yet verified/);
    expect(calc.pcb.additionalSen).toBeGreaterThan(0);
    expect((mine.snapshot as { name: string }).name).toBeTruthy();

    // Maker-checker.
    await expect(approveRun(checker, run.id)).rejects.toThrow(/pending approval/);
    await submitRun(maker, run.id);
    await expect(approveRun(maker, run.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(recalculateRun(maker, run.id)).rejects.toThrow(/draft/);
    await approveRun(checker, run.id);
    const payslips = await db.payslip.count({ where: { payrollItem: { runId: run.id } } });
    expect(payslips).toBe(fresh.employeeCount);
    // Approved runs are immutable.
    await expect(recalculateRun(maker, run.id)).rejects.toThrow(/draft/);
    await expect(saveVariableItem(maker, { periodId: period.id, employeeId: empId, componentId: incentive.id, amount: 1, note: "late change" })).rejects.toThrow();

    // Reversal: negated mirror run, original kept and marked REVERSED, period reopened.
    const reversal = await reverseRun(checker, run.id, "Incorrect incentive amount");
    const original = await db.payrollRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(original.status).toBe("REVERSED");
    expect(Number(reversal.totalNet)).toBeCloseTo(-Number(original.totalNet), 2);
    expect(await db.payrollItem.count({ where: { runId: reversal.id } })).toBe(original.employeeCount);
    expect(await db.payslip.count({ where: { payrollItem: { runId: run.id } } })).toBe(payslips); // history preserved
    expect((await db.payrollPeriod.findUniqueOrThrow({ where: { id: period.id } })).status).toBe("OPEN");

    // A corrected run can now be processed for the same period.
    const corrected = await createRun(maker, period.id);
    expect(corrected.runNumber).toBeGreaterThan(reversal.runNumber);
    await submitRun(maker, corrected.id);
    await approveRun(checker, corrected.id);
    await markRunPaid(checker, corrected.id);
    await lockPayrollRun(checker, corrected.id);
    expect((await db.payrollPeriod.findUniqueOrThrow({ where: { id: period.id } })).status).toBe("CLOSED");
  });

  it("refuses to reverse a period when a later period is already finalised", async () => {
    const oldest = await db.payrollRun.findFirstOrThrow({ where: { type: "REGULAR", status: "LOCKED" }, include: { period: true }, orderBy: [{ period: { year: "asc" } }, { period: { month: "asc" } }] });
    await expect(reverseRun(await as(USERS.hrAdmin), oldest.id, "Test")).rejects.toThrow(/later period/);
  });

  it("enforces one live regular run per period at the database level", async () => {
    const live = await db.payrollRun.findFirstOrThrow({ where: { type: "REGULAR", status: { not: "REVERSED" } } });
    await expect(db.payrollRun.create({ data: { periodId: live.periodId, runNumber: 999, type: "REGULAR", status: "DRAFT" } })).rejects.toThrow();
  });

  it("gives the system administrator no payroll access", async () => {
    const sa = await as(USERS.superAdmin);
    const period = await db.payrollPeriod.findFirstOrThrow();
    await expect(createRun(sa, period.id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("uses year-to-date opening balances (TP3) in PCB and freezes them once later payroll is final", async () => {
    const qa = await db.employee.findFirstOrThrow({ where: { workEmail: "syafiqah.kamal@ttraders.example" } });
    const oct = await db.payrollItem.findFirstOrThrow({ where: { employeeId: qa.id, run: { type: "REGULAR", period: { year: 2026, month: 10 } } } });
    const ytd = (oct.calculation as { inputs: { ytd: { normalTaxableSen: number; pcbSen: number } } }).inputs.ytd;
    expect(ytd.normalTaxableSen).toBe(4_050_000);
    expect(ytd.pcbSen).toBe(121_560);
    await expect(
      saveYtdOpening(await as(USERS.hrExec), { employeeId: qa.id, year: 2026, throughMonth: 9, source: "PREVIOUS_EMPLOYER", normalRemuneration: 1, additionalRemuneration: 0, epfEmployee: 0, pcb: 0, zakat: 0, note: null }),
    ).rejects.toThrow(/finalised/);
  });
});
