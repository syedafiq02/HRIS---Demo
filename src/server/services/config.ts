import "server-only";
import { db } from "@/lib/db";
import { toDbDate } from "@/lib/time";
import { assertCan, type AuthContext } from "../auth/context";

/** Read models for the administration screens. Writes live in the owning module's service. */

export async function listLeaveTypesForConfig(ctx: AuthContext) {
  assertCan(ctx, "leave.configure");
  return db.leaveType.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { policies: { orderBy: { minServiceMonths: "asc" } } },
  });
}

export async function listShiftsForConfig(ctx: AuthContext) {
  assertCan(ctx, "attendance.configure");
  const [shifts, schedules] = await Promise.all([
    db.shift.findMany({ orderBy: { startTime: "asc" }, include: { _count: { select: { scheduleDays: true } } } }),
    db.workSchedule.findMany({ orderBy: { name: "asc" }, include: { days: { orderBy: { dayOfWeek: "asc" }, include: { shift: { select: { code: true } } } }, _count: { select: { employees: true } } } }),
  ]);
  return { shifts, schedules };
}

export async function listHolidaysForConfig(ctx: AuthContext, year: number) {
  assertCan(ctx, "attendance.configure");
  return db.holiday.findMany({ where: { date: { gte: toDbDate(`${year}-01-01`), lte: toDbDate(`${year}-12-31`) } }, orderBy: { date: "asc" } });
}

export async function listAuditActors() {
  return db.user.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

export async function listAuditEntityTypes() {
  const rows = await db.auditLog.findMany({ distinct: ["entityType"], select: { entityType: true }, orderBy: { entityType: "asc" } });
  return rows.map((r) => r.entityType);
}
