import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { blindIndex, decryptString } from "@/lib/crypto";
import { hireCandidate, setOfferStatus, moveStage } from "@/server/services/recruitment";
import { saveGoal } from "@/server/services/performance";
import { cancelEnrollment } from "@/server/services/training";
import { revealSensitive } from "@/server/services/employees";
import { as, USERS } from "./helpers";

describe("data protection", () => {
  it("stores identity numbers encrypted with a searchable blind index", async () => {
    const rows = await db.$queryRaw<{ ic_number_enc: string | null; ic_number_hash: string | null; ic_number_last4: string | null; id: string }[]>`
      SELECT id, ic_number_enc, ic_number_hash, ic_number_last4 FROM employees WHERE ic_number_enc IS NOT NULL LIMIT 5`;
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.ic_number_enc).toMatch(/^v1:/);
      expect(r.ic_number_enc).not.toMatch(/\d{6}-\d{2}-\d{4}/);
      const plain = decryptString(r.ic_number_enc!);
      expect(blindIndex(plain)).toBe(r.ic_number_hash);
      expect(plain.endsWith(r.ic_number_last4!)).toBe(true);
    }
    // Bank account numbers are encrypted too.
    const bank = await db.employeeBankAccount.findFirstOrThrow();
    expect(bank.accountNoEnc).toMatch(/^v1:/);
  });

  it("makes the audit log append-only", async () => {
    const entry = await db.auditLog.findFirstOrThrow();
    await expect(db.auditLog.update({ where: { id: entry.id }, data: { summary: "tampered" } })).rejects.toThrow();
    await expect(db.auditLog.delete({ where: { id: entry.id } })).rejects.toThrow();
    expect((await db.auditLog.findUniqueOrThrow({ where: { id: entry.id } })).summary).toBe(entry.summary);
  });

  it("never writes password hashes or session tokens into audit entries", async () => {
    const leaks = await db.auditLog.count({ where: { OR: [{ summary: { contains: "$2" } }, { changes: { string_contains: "$2a$" } }, { changes: { string_contains: "$2b$" } }] } });
    expect(leaks).toBe(0);
  });
});

describe("recruitment → employee conversion", () => {
  it("hires a candidate only with an accepted offer and creates the employee record", async () => {
    const hr = await as(USERS.hrAdmin);
    const app = await db.application.findFirstOrThrow({ where: { stage: "OFFERED" }, include: { candidate: true, offers: true } });
    const input = { applicationId: app.id, gender: "MALE" as const, dateOfBirth: "1992-02-02", citizenship: "CITIZEN" as const, icNumber: "920202-99-5555", passportNo: null, workEmail: "new.hire@ttraders.example", positionId: null, managerId: null, createAccount: true };
    await expect(hireCandidate(hr, input)).rejects.toThrow(/accepted offer/);
    await setOfferStatus(hr, app.offers[0].id, "ACCEPTED");
    const result = await hireCandidate(hr, input);
    const emp = await db.employee.findFirstOrThrow({ where: { workEmail: "new.hire@ttraders.example" } });
    expect(emp.firstName).toBe(app.candidate.firstName);
    expect(emp.employeeNo).toMatch(/^TTR-EMP-\d{4}$/);
    expect(emp.icNumberEnc).toMatch(/^v1:/);
    expect((await db.application.findUniqueOrThrow({ where: { id: app.id } })).stage).toBe("HIRED");
    expect(await db.user.count({ where: { email: "new.hire@ttraders.example", mustChangePassword: true } })).toBe(1);
    expect(result).toBeTruthy();
    // Hiring is only possible through the conversion flow, never by a stage move.
    const other = await db.application.findFirst({ where: { stage: "INTERVIEW" } });
    if (other) await expect(moveStage(hr, { applicationId: other.id, stage: "HIRED", note: null })).rejects.toThrow(/Convert to employee/);
  });

  it("only HR can reveal the new hire's identifiers", async () => {
    const emp = await db.employee.findFirstOrThrow({ where: { workEmail: "new.hire@ttraders.example" } });
    expect(await revealSensitive(await as(USERS.hrAdmin), emp.id, "icNumber")).toBe("920202-99-5555");
    await expect(revealSensitive(await as(USERS.superAdmin), emp.id, "icNumber")).rejects.toThrow();
  });
});

describe("performance & training rules", () => {
  it("caps goal weights at 100% per cycle", async () => {
    const review = await db.performanceReview.findFirstOrThrow({ where: { status: "SELF_ASSESSMENT", cycle: { status: "ACTIVE" } }, include: { employee: { include: { user: true } } } });
    const ctx = await as(review.employee.user!.email);
    const existing = await db.performanceGoal.aggregate({ where: { employeeId: review.employeeId, cycleId: review.cycleId, status: { not: "CANCELLED" } }, _sum: { weight: true } });
    const remaining = 100 - (existing._sum.weight ?? 0);
    await expect(saveGoal(ctx, { employeeId: review.employeeId, cycleId: review.cycleId, title: "Too heavy", kpi: null, target: null, description: null, weight: remaining + 1, dueDate: null })).rejects.toThrow(/exceed 100%/);
    if (remaining > 0) await saveGoal(ctx, { employeeId: review.employeeId, cycleId: review.cycleId, title: "Fits exactly", kpi: null, target: null, description: null, weight: remaining, dueDate: null });
  });

  it("waitlists over-capacity enrolments and promotes the next person on cancellation", async () => {
    const prog = await db.trainingProgramme.findFirstOrThrow({ where: { title: { startsWith: "Advanced Excel" } } });
    const enr = await db.trainingEnrollment.findMany({ where: { programmeId: prog.id }, orderBy: { enrolledAt: "asc" } });
    expect(enr.filter((e) => e.status === "REGISTERED").length).toBe(prog.capacity);
    const waitlisted = enr.find((e) => e.status === "WAITLISTED")!;
    expect(waitlisted).toBeTruthy();
    const registered = enr.find((e) => e.status === "REGISTERED")!;
    await cancelEnrollment(await as(USERS.hrAdmin), registered.id);
    expect((await db.trainingEnrollment.findUniqueOrThrow({ where: { id: waitlisted.id } })).status).toBe("REGISTERED");
    const user = await db.user.findFirstOrThrow({ where: { employeeId: waitlisted.employeeId } });
    expect(await db.notification.count({ where: { userId: user.id, title: { contains: "waitlist" } } })).toBe(1);
  });
});
