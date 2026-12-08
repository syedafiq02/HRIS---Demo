import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { ForbiddenError } from "@/lib/errors";
import { toDbDate, zonedInstant } from "@/lib/time";
import { clockIn, clockOut, decideOvertime, hrAdjustAttendance, requestCorrection, requestOvertime, reviewCorrection } from "@/server/services/attendance";
import { as, employeeIdOf, USERS, workingDay } from "./helpers";

describe("attendance", () => {
  it("clocks in/out with server time, computes lateness and overtime, and blocks duplicates", async () => {
    const emp = await as(USERS.employee);
    const day = await workingDay("2027-06-07");
    const rec = await clockIn(emp, "OFFICE", zonedInstant(day, "08:25")); // DAY shift 08:00–17:00
    expect(rec.status).toBe("LATE");
    expect(rec.lateMinutes).toBeGreaterThan(0);
    await expect(clockIn(emp, "OFFICE", zonedInstant(day, "08:30"))).rejects.toThrow(/already clocked in/);

    const out = await clockOut(emp, zonedInstant(day, "18:40"));
    expect(out.clockOutAt).not.toBeNull();
    expect(out.overtimeMinutes).toBe(100);
    expect(out.workedMinutes).toBe(10 * 60 + 15 - 60); // 08:25–18:40 (615 min) minus 60 min break
    await expect(clockOut(emp, zonedInstant(day, "19:00"))).rejects.toThrow(/not clocked in/);

    // Overtime claim cannot exceed what the clock recorded.
    await expect(requestOvertime(emp, { workDate: day, minutes: 120, reason: "Urgent customer order" })).rejects.toThrow(/available/);
    const ot = await requestOvertime(emp, { workDate: day, minutes: 90, reason: "Urgent customer order" });
    expect(ot.status).toBe("PENDING_MANAGER");
    expect(Number(ot.rateMultiplier)).toBe(1.5);
    await expect(decideOvertime(emp, ot.id, true, null)).rejects.toBeInstanceOf(ForbiddenError);
    await decideOvertime(await as(USERS.manager), ot.id, true, null);
    await decideOvertime(await as(USERS.hrAdmin), ot.id, true, null);
    expect((await db.overtimeRecord.findUniqueOrThrow({ where: { id: ot.id } })).status).toBe("APPROVED");
  });

  it("routes a missed clock-out through a correction approved by the manager, preserving history", async () => {
    const emp = await as(USERS.linePeer);
    const day = await workingDay("2027-06-14");
    await clockIn(emp, "OFFICE", zonedInstant(day, "07:55"));
    const now = zonedInstant(day, "23:00");
    await expect(requestCorrection(emp, { workDate: day, clockIn: null, clockOut: "07:00", clockOutNextDay: false, reason: "Forgot to clock out" }, now)).rejects.toThrow(/after clock-in/);
    const adj = await requestCorrection(emp, { workDate: day, clockIn: null, clockOut: "17:05", clockOutNextDay: false, reason: "Forgot to clock out" }, now);
    await expect(requestCorrection(emp, { workDate: day, clockIn: null, clockOut: "17:10", clockOutNextDay: false, reason: "Again" }, now)).rejects.toThrow(/already pending/);
    await expect(reviewCorrection(await as(USERS.engineer), adj.id, true, null)).rejects.toThrow();
    await reviewCorrection(await as(USERS.manager), adj.id, true, "Confirmed with line leader");

    const rec = await db.attendanceRecord.findUniqueOrThrow({ where: { employeeId_workDate: { employeeId: emp.employeeId!, workDate: toDbDate(day) } } });
    expect(rec.clockOutAt?.toISOString()).toBe(zonedInstant(day, "17:05").toISOString());
    expect(rec.status).toBe("PRESENT");
    const stored = await db.attendanceAdjustment.findUniqueOrThrow({ where: { id: adj.id } });
    expect(stored.previousClockOut).toBeNull();
    expect(stored.status).toBe("APPROVED");
  });

  it("allows HR adjustments with a mandatory reason, never on one's own record, and audits them", async () => {
    const hr = await as(USERS.hrAdmin);
    const target = await employeeIdOf(USERS.engineer);
    const day = await workingDay("2027-06-21");
    await expect(hrAdjustAttendance(hr, { employeeId: hr.employeeId!, workDate: day, clockIn: "09:00", clockOut: "18:00", clockOutNextDay: false, reason: "Self" })).rejects.toBeInstanceOf(ForbiddenError);
    await hrAdjustAttendance(hr, { employeeId: target, workDate: day, clockIn: "09:00", clockOut: "18:00", clockOutNextDay: false, reason: "Biometric terminal outage" });
    const rec = await db.attendanceRecord.findUniqueOrThrow({ where: { employeeId_workDate: { employeeId: target, workDate: toDbDate(day) } } });
    expect(rec.clockInSource).toBe("HR_ADJUSTMENT");
    expect(rec.workedMinutes).toBe(8 * 60);
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "ATTENDANCE_ADJUSTED", entityId: rec.id } });
    expect(log.actorUserId).toBe(hr.userId);
    expect(log.changes).toMatchObject({ reason: "Biometric terminal outage" });
  });

  it("gives deactivated users no session context at all", async () => {
    const leaver = await db.user.findFirstOrThrow({ where: { isActive: false } });
    const { loadAuthContext } = await import("@/server/auth/context");
    await expect(loadAuthContext(leaver.id)).rejects.toThrow();
  });
});
