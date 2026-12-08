import { db } from "@/lib/db";
import { addDaysISO, fromDbDate, type ISODate, monthBounds, todayISO, toDbDate } from "@/lib/time";
import type { Prisma } from "@/generated/prisma/client";
import { can, type AuthContext } from "../auth/context";
import { managedEmployeeIds } from "../auth/scope";
import { available, ensureBalance } from "./leave";

const ACTIVE = ["ACTIVE", "PROBATION", "ON_LEAVE"] as const;

export type DateRange = { from: ISODate; to: ISODate };

export function defaultRange(): DateRange {
  const t = todayISO();
  const { start } = monthBounds(Number(t.slice(0, 4)), Number(t.slice(5, 7)));
  return { from: start, to: t };
}

/** Workforce, attendance, leave, payroll, recruitment, training and performance KPIs (HR view). */
export async function hrKpis(range: DateRange, departmentId?: string) {
  const emp: Prisma.EmployeeWhereInput = { deletedAt: null, ...(departmentId ? { departmentId } : {}) };
  const from = toDbDate(range.from);
  const to = toDbDate(range.to);
  const [total, active, newHires, separated, attendance, pendingLeave, lastRun, pipeline, trainingAgg, perfAgg] = await Promise.all([
    db.employee.count({ where: emp }),
    db.employee.count({ where: { ...emp, status: { in: [...ACTIVE] } } }),
    db.employee.count({ where: { ...emp, joinDate: { gte: from, lte: to } } }),
    db.employee.count({ where: { ...emp, status: { in: ["RESIGNED", "TERMINATED"] }, exitDate: { gte: from, lte: to } } }),
    db.attendanceRecord.groupBy({ by: ["status"], where: { workDate: { gte: from, lte: to }, employee: emp }, _count: true }),
    db.leaveRequest.count({ where: { status: { in: ["PENDING_MANAGER", "PENDING_HR"] }, employee: emp } }),
    db.payrollRun.findFirst({ where: { type: "REGULAR", status: { in: ["APPROVED", "PAID", "LOCKED"] } }, orderBy: [{ period: { year: "desc" } }, { period: { month: "desc" } }], include: { period: true } }),
    db.application.groupBy({ by: ["stage"], _count: true, where: { vacancy: departmentId ? { departmentId } : {} } }),
    db.trainingEnrollment.groupBy({ by: ["status"], _count: true, where: { employee: emp, programme: { endDate: { lte: toDbDate(todayISO()) } } } }),
    db.performanceReview.groupBy({ by: ["overallRating"], _count: true, where: { employee: emp, overallRating: { not: null }, cycle: { status: { in: ["ACTIVE", "CLOSED"] } } } }),
  ]);
  const a = Object.fromEntries(attendance.map((g) => [g.status, g._count])) as Record<string, number>;
  const present = (a.PRESENT ?? 0) + (a.LATE ?? 0) + (a.HALF_DAY ?? 0);
  const expected = present + (a.ABSENT ?? 0);
  const t = Object.fromEntries(trainingAgg.map((g) => [g.status, g._count])) as Record<string, number>;
  const tDone = t.COMPLETED ?? 0;
  const tDenom = tDone + (t.FAILED ?? 0) + (t.NO_SHOW ?? 0) + (t.REGISTERED ?? 0) + (t.ATTENDED ?? 0);
  return {
    total,
    active,
    newHires,
    separated,
    attendanceRate: expected ? Math.round((present / expected) * 1000) / 10 : null,
    lateCount: a.LATE ?? 0,
    pendingLeave,
    payroll: lastRun ? { period: `${lastRun.period.year}-${String(lastRun.period.month).padStart(2, "0")}`, gross: Number(lastRun.totalGross), net: Number(lastRun.totalNet), employerCost: Number(lastRun.totalEmployerCost) } : null,
    pipeline: Object.fromEntries(pipeline.map((p) => [p.stage, p._count])) as Record<string, number>,
    trainingCompletionRate: tDenom ? Math.round((tDone / tDenom) * 1000) / 10 : null,
    performance: perfAgg.map((p) => ({ rating: p.overallRating ?? "—", count: p._count })),
  };
}

export async function headcountByDepartment() {
  const rows = await db.department.findMany({
    where: { isActive: true },
    select: { name: true, _count: { select: { employees: { where: { deletedAt: null, status: { in: [...ACTIVE] } } } } } },
    orderBy: { name: "asc" },
  });
  return rows.map((r) => ({ name: r.name, count: r._count.employees }));
}

export async function payrollTrend(months = 6) {
  const runs = await db.payrollRun.findMany({
    where: { type: "REGULAR", status: { in: ["APPROVED", "PAID", "LOCKED"] } },
    orderBy: [{ period: { year: "desc" } }, { period: { month: "desc" } }],
    take: months,
    include: { period: true },
  });
  return runs
    .reverse()
    .map((r) => ({ period: `${r.period.year}-${String(r.period.month).padStart(2, "0")}`, gross: Number(r.totalGross), net: Number(r.totalNet), employerCost: Number(r.totalEmployerCost) }));
}

export async function attendanceTrend(days = 14, employeeIds?: string[]) {
  const end = addDaysISO(todayISO(), -1);
  const start = addDaysISO(end, -(days - 1));
  const rows = await db.attendanceRecord.groupBy({
    by: ["workDate", "status"],
    where: { workDate: { gte: toDbDate(start), lte: toDbDate(end) }, ...(employeeIds ? { employeeId: { in: employeeIds } } : {}) },
    _count: true,
  });
  const map = new Map<string, { date: string; present: number; late: number; absent: number; leave: number }>();
  for (let d = start; d <= end; d = addDaysISO(d, 1)) map.set(d, { date: d.slice(5), present: 0, late: 0, absent: 0, leave: 0 });
  for (const r of rows) {
    const m = map.get(fromDbDate(r.workDate));
    if (!m) continue;
    if (r.status === "PRESENT" || r.status === "HALF_DAY") m.present += r._count;
    else if (r.status === "LATE") m.late += r._count;
    else if (r.status === "ABSENT") m.absent += r._count;
    else if (r.status === "ON_LEAVE") m.leave += r._count;
  }
  return [...map.values()].filter((d) => d.present + d.late + d.absent + d.leave > 0);
}

export async function leaveByType(year: number, employeeIds?: string[]) {
  const rows = await db.leaveRequest.groupBy({
    by: ["leaveTypeId"],
    where: { status: "APPROVED", startDate: { gte: toDbDate(`${year}-01-01`), lte: toDbDate(`${year}-12-31`) }, ...(employeeIds ? { employeeId: { in: employeeIds } } : {}) },
    _sum: { days: true },
  });
  const types = await db.leaveType.findMany({ select: { id: true, name: true, color: true } });
  return rows.map((r) => {
    const t = types.find((x) => x.id === r.leaveTypeId);
    return { name: t?.name ?? "—", color: t?.color ?? "#64748B", days: Number(r._sum.days ?? 0) };
  });
}

export async function managerOverview(ctx: AuthContext) {
  const team = ctx.employeeId ? await managedEmployeeIds(ctx.employeeId) : [];
  const today = todayISO();
  const [members, todayRecords, pendingLeave, pendingOt, pendingReviews, onLeaveToday] = await Promise.all([
    db.employee.findMany({ where: { id: { in: team }, status: { in: [...ACTIVE] } }, select: { id: true, firstName: true, lastName: true, position: { select: { title: true } } }, orderBy: { firstName: "asc" } }),
    db.attendanceRecord.findMany({ where: { employeeId: { in: team }, workDate: toDbDate(today) }, select: { employeeId: true, status: true, clockInAt: true, clockOutAt: true } }),
    db.leaveRequest.count({ where: { employeeId: { in: team }, status: "PENDING_MANAGER" } }),
    db.overtimeRecord.count({ where: { employeeId: { in: team }, status: "PENDING_MANAGER" } }),
    db.performanceReview.count({ where: { employeeId: { in: team }, status: "MANAGER_REVIEW" } }),
    db.leaveRequest.findMany({ where: { employeeId: { in: team }, status: "APPROVED", startDate: { lte: toDbDate(today) }, endDate: { gte: toDbDate(today) } }, select: { employeeId: true } }),
  ]);
  const onLeave = new Set(onLeaveToday.map((l) => l.employeeId));
  const rec = new Map(todayRecords.map((r) => [r.employeeId, r]));
  return {
    teamIds: team,
    members: members.map((m) => ({ ...m, today: onLeave.has(m.id) ? "ON_LEAVE" : (rec.get(m.id)?.status ?? "NOT_CLOCKED_IN"), clockInAt: rec.get(m.id)?.clockInAt ?? null })),
    pendingLeave,
    pendingOt,
    pendingReviews,
  };
}

export async function adminOverview() {
  const since = new Date(Date.now() - 7 * 86_400_000);
  const [users, activeUsers, locked, roles, failedLogins, recentSecurity, recentActivity, activeSessions] = await Promise.all([
    db.user.count({ where: { deletedAt: null } }),
    db.user.count({ where: { deletedAt: null, isActive: true } }),
    db.user.count({ where: { lockedUntil: { gt: new Date() } } }),
    db.role.findMany({ select: { name: true, _count: { select: { users: true } } }, orderBy: { name: "asc" } }),
    db.auditLog.count({ where: { category: "SECURITY", action: { in: ["LOGIN_FAILED", "ACCOUNT_LOCKED", "LOGIN_RATE_LIMITED"] }, createdAt: { gte: since } } }),
    db.auditLog.findMany({ where: { category: "SECURITY" }, orderBy: { createdAt: "desc" }, take: 8, include: { actor: { select: { name: true } } } }),
    db.auditLog.findMany({ where: { category: { not: "SECURITY" } }, orderBy: { createdAt: "desc" }, take: 8, include: { actor: { select: { name: true } } } }),
    db.session.count({ where: { revokedAt: null, expiresAt: { gt: new Date() } } }),
  ]);
  return { users, activeUsers, locked, roles: roles.map((r) => ({ name: r.name, users: r._count.users })), failedLogins, recentSecurity, recentActivity, activeSessions };
}

export async function employeeOverview(ctx: AuthContext) {
  if (!ctx.employeeId) return null;
  const year = Number(todayISO().slice(0, 4));
  const [employee, types, recentLeave, latestPayslip, holidays] = await Promise.all([
    db.employee.findUnique({ where: { id: ctx.employeeId }, select: { id: true, employeeNo: true, firstName: true, lastName: true, joinDate: true, status: true, department: { select: { name: true } }, position: { select: { title: true } }, manager: { select: { firstName: true, lastName: true } }, gender: true } }),
    db.leaveType.findMany({ where: { isActive: true, hasBalance: true }, orderBy: { sortOrder: "asc" }, take: 4 }),
    db.leaveRequest.findMany({ where: { employeeId: ctx.employeeId }, orderBy: { createdAt: "desc" }, take: 4, include: { leaveType: { select: { name: true } } } }),
    can(ctx, "payslip.view.self")
      ? db.payslip.findFirst({ where: { employeeId: ctx.employeeId, payrollItem: { run: { type: "REGULAR" } } }, orderBy: { publishedAt: "desc" }, include: { payrollItem: { select: { id: true, netPay: true, run: { select: { period: { select: { year: true, month: true } } } } } } } })
      : null,
    db.holiday.findMany({ where: { date: { gte: toDbDate(todayISO()) } }, orderBy: { date: "asc" }, take: 5 }),
  ]);
  const balances = [];
  for (const t of types) {
    if (t.genderRestriction && t.genderRestriction !== employee?.gender) continue;
    const b = await ensureBalance(db, ctx.employeeId, t.id, year);
    balances.push({ name: t.name, color: t.color, available: available(b), entitled: Number(b.entitled) + Number(b.carriedForward) + Number(b.adjusted) });
  }
  return { employee, balances, recentLeave, latestPayslip, holidays };
}
