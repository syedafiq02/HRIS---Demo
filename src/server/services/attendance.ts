import type { z } from "zod";
import { db, type DbOrTx, type Tx } from "@/lib/db";
import { DomainError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { addDaysISO, businessDateOf, fromDbDate, isoWeekday, type ISODate, monthBounds, todayISO, toDbDate, zonedInstant } from "@/lib/time";
import type { AttendanceStatus, Prisma, Shift } from "@/generated/prisma/client";
import type {
  correctionSchema,
  holidaySchema,
  hrAdjustmentSchema,
  overtimeRequestSchema,
  scheduleSchema,
  shiftAssignmentSchema,
  shiftSchema,
} from "@/lib/validation/attendance";
import { computeAttendance, overtimeMultiplier, type ShiftRule } from "../attendance-calc";
import { audit } from "../audit";
import { assertCan, assertEmployeeLinked, can, type AuthContext } from "../auth/context";
import { assertInScope, managedEmployeeIds, resolveScope, scopeWhere } from "../auth/scope";
import { notify, userIdOfEmployee, userIdsWithPermission } from "../notify";
import { getSetting } from "./settings";

export const ATTENDANCE_VIEW = { all: "attendance.view.all", team: "attendance.view.team" } as const;

// ─────────────────────────── Schedule resolution ───────────────────────────

export type DayPlan = { shift: Shift | null; isHoliday: boolean; holidayName: string | null };

export async function resolveDayPlan(employeeId: string, workDate: ISODate, client: DbOrTx = db): Promise<DayPlan> {
  // Sequential on purpose: `client` may be an interactive transaction (one connection).
  const assignment = await client.shiftAssignment.findUnique({ where: { employeeId_workDate: { employeeId, workDate: toDbDate(workDate) } }, include: { shift: true } });
  const employee = await client.employee.findUnique({ where: { id: employeeId }, select: { workScheduleId: true } });
  const holiday = await client.holiday.findFirst({ where: { date: toDbDate(workDate) } });
  let shift: Shift | null = null;
  if (assignment) shift = assignment.shift;
  else {
    const scheduleId =
      employee?.workScheduleId ?? (await client.workSchedule.findFirst({ where: { isDefault: true, isActive: true }, select: { id: true } }))?.id;
    if (scheduleId) {
      const day = await client.workScheduleDay.findUnique({ where: { scheduleId_dayOfWeek: { scheduleId, dayOfWeek: isoWeekday(workDate) } }, include: { shift: true } });
      shift = day?.shift ?? null;
    }
  }
  return { shift, isHoliday: !!holiday, holidayName: holiday?.name ?? null };
}

/** Plan a whole date range at once (used by leave day counting and timesheets). */
export async function resolvePlans(employeeId: string, start: ISODate, end: ISODate, client: DbOrTx = db): Promise<Map<ISODate, DayPlan>> {
  const assignments = await client.shiftAssignment.findMany({ where: { employeeId, workDate: { gte: toDbDate(start), lte: toDbDate(end) } }, include: { shift: true } });
  const employee = await client.employee.findUnique({ where: { id: employeeId }, select: { workScheduleId: true } });
  const holidays = await client.holiday.findMany({ where: { date: { gte: toDbDate(start), lte: toDbDate(end) } } });
  const defaultSchedule = await client.workSchedule.findFirst({ where: { isDefault: true, isActive: true }, select: { id: true } });
  const scheduleId = employee?.workScheduleId ?? defaultSchedule?.id;
  const days = scheduleId ? await client.workScheduleDay.findMany({ where: { scheduleId }, include: { shift: true } }) : [];
  const byDow = new Map(days.map((d) => [d.dayOfWeek, d.shift]));
  const assigned = new Map(assignments.map((a) => [fromDbDate(a.workDate), a.shift]));
  const hol = new Map(holidays.map((h) => [fromDbDate(h.date), h.name]));
  const out = new Map<ISODate, DayPlan>();
  for (let d = start; d <= end; d = addDaysISO(d, 1)) {
    const shift = assigned.has(d) ? (assigned.get(d) ?? null) : (byDow.get(isoWeekday(d)) ?? null);
    out.set(d, { shift, isHoliday: hol.has(d), holidayName: hol.get(d) ?? null });
  }
  return out;
}

function shiftRule(s: Shift | null): ShiftRule | null {
  return s ? { startTime: s.startTime, endTime: s.endTime, breakMinutes: s.breakMinutes, graceMinutes: s.graceMinutes, halfDayMinutes: s.halfDayMinutes } : null;
}

async function hasHalfDayLeave(employeeId: string, date: ISODate, client: DbOrTx) {
  const n = await client.leaveRequest.count({ where: { employeeId, status: "APPROVED", dayPortion: { not: "FULL" }, startDate: toDbDate(date) } });
  return n > 0;
}

async function recompute(client: DbOrTx, employeeId: string, workDate: ISODate, clockIn: Date | null, clockOut: Date | null) {
  const plan = await resolveDayPlan(employeeId, workDate, client);
  const settings = await getSetting("attendance", client);
  const halfLeave = await hasHalfDayLeave(employeeId, workDate, client);
  const calc = computeAttendance({ workDate, shift: shiftRule(plan.shift), isHoliday: plan.isHoliday, hasHalfDayLeave: halfLeave }, clockIn, clockOut, settings);
  return { plan, calc };
}

// ─────────────────────────── Clock in / out (server time only) ───────────────────────────

export async function clockIn(ctx: AuthContext, workMode: "OFFICE" | "REMOTE" | "FIELD", now: Date = new Date()) {
  assertCan(ctx, "attendance.clock");
  const employeeId = assertEmployeeLinked(ctx);
  const settings = await getSetting("attendance");
  if (workMode === "REMOTE" && !settings.allowRemoteClockIn) throw new DomainError("Remote clock-in is disabled by company policy.");
  const workDate = businessDateOf(now);
  return db.$transaction(async (tx) => {
    const employee = await tx.employee.findUniqueOrThrow({ where: { id: employeeId } });
    if (!["ACTIVE", "PROBATION", "ON_LEAVE"].includes(employee.status)) throw new ForbiddenError("Inactive employees cannot clock in.");
    const existing = await tx.attendanceRecord.findUnique({ where: { employeeId_workDate: { employeeId, workDate: toDbDate(workDate) } } });
    if (existing?.clockInAt) throw new DomainError("You have already clocked in today.");
    const { plan, calc } = await recompute(tx, employeeId, workDate, now, null);
    const data = {
      shiftId: plan.shift?.id ?? null,
      scheduledStart: calc.scheduledStart,
      scheduledEnd: calc.scheduledEnd,
      clockInAt: now,
      clockInSource: "WEB" as const,
      clockInIp: ctx.ip ?? null,
      workMode,
      lateMinutes: calc.lateMinutes,
      status: calc.status as AttendanceStatus,
    };
    const rec = existing
      ? await tx.attendanceRecord.update({ where: { id: existing.id }, data })
      : await tx.attendanceRecord.create({ data: { employeeId, workDate: toDbDate(workDate), ...data } });
    await audit(tx, ctx, { category: "WORKFLOW", action: "CLOCK_IN", entityType: "AttendanceRecord", entityId: rec.id, summary: `Clocked in (${workMode.toLowerCase()})${calc.lateMinutes ? `, ${calc.lateMinutes} min late` : ""}`, raw: true });
    return rec;
  });
}

export async function clockOut(ctx: AuthContext, now: Date = new Date()) {
  assertCan(ctx, "attendance.clock");
  const employeeId = assertEmployeeLinked(ctx);
  const today = businessDateOf(now);
  return db.$transaction(async (tx) => {
    // Open record from today, or yesterday for shifts crossing midnight.
    const open = await tx.attendanceRecord.findFirst({
      where: { employeeId, clockInAt: { not: null }, clockOutAt: null, workDate: { in: [toDbDate(today), toDbDate(addDaysISO(today, -1))] } },
      orderBy: { workDate: "desc" },
    });
    if (!open || !open.clockInAt) throw new DomainError("You have not clocked in yet.");
    if (now <= open.clockInAt) throw new DomainError("Clock-out must be after clock-in.");
    const workDate = fromDbDate(open.workDate);
    if (workDate !== today) {
      const plan = await resolveDayPlan(employeeId, workDate, tx);
      const crossesMidnight = plan.shift && plan.shift.endTime <= plan.shift.startTime;
      if (!crossesMidnight) throw new DomainError("Yesterday's record is still open. Please submit an attendance correction instead.");
    }
    const { calc } = await recompute(tx, employeeId, workDate, open.clockInAt, now);
    const rec = await tx.attendanceRecord.update({
      where: { id: open.id },
      data: {
        clockOutAt: now,
        clockOutSource: "WEB",
        clockOutIp: ctx.ip ?? null,
        workedMinutes: calc.workedMinutes,
        breakMinutes: calc.breakMinutes,
        lateMinutes: calc.lateMinutes,
        earlyLeaveMinutes: calc.earlyLeaveMinutes,
        overtimeMinutes: calc.overtimeMinutes,
        status: calc.status,
      },
    });
    await audit(tx, ctx, { category: "WORKFLOW", action: "CLOCK_OUT", entityType: "AttendanceRecord", entityId: rec.id, summary: `Clocked out — ${(calc.workedMinutes / 60).toFixed(2)} h worked`, raw: true });
    return rec;
  });
}

export async function getTodayStatus(ctx: AuthContext, now: Date = new Date()) {
  if (!ctx.employeeId) return null;
  const today = businessDateOf(now);
  const [record, plan, openPrev] = await Promise.all([
    db.attendanceRecord.findUnique({ where: { employeeId_workDate: { employeeId: ctx.employeeId, workDate: toDbDate(today) } } }),
    resolveDayPlan(ctx.employeeId, today),
    db.attendanceRecord.findFirst({ where: { employeeId: ctx.employeeId, workDate: toDbDate(addDaysISO(today, -1)), clockInAt: { not: null }, clockOutAt: null } }),
  ]);
  return { today, record, plan: { shiftName: plan.shift?.name ?? null, start: plan.shift?.startTime ?? null, end: plan.shift?.endTime ?? null, isHoliday: plan.isHoliday, holidayName: plan.holidayName }, openPrev };
}

// ─────────────────────────── Timesheets & lists ───────────────────────────

export async function getMonthlyTimesheet(ctx: AuthContext, employeeId: string, year: number, month: number) {
  if (ctx.employeeId !== employeeId) await assertInScope(ctx, employeeId, ATTENDANCE_VIEW);
  const { start, end } = monthBounds(year, month);
  const [records, plans, leaves] = await Promise.all([
    db.attendanceRecord.findMany({ where: { employeeId, workDate: { gte: toDbDate(start), lte: toDbDate(end) } }, orderBy: { workDate: "asc" } }),
    resolvePlans(employeeId, start, end),
    db.leaveRequest.findMany({
      where: { employeeId, status: "APPROVED", startDate: { lte: toDbDate(end) }, endDate: { gte: toDbDate(start) } },
      include: { leaveType: { select: { name: true } } },
    }),
  ]);
  const byDate = new Map(records.map((r) => [fromDbDate(r.workDate), r]));
  const days = [...plans.entries()].map(([date, plan]) => {
    const leave = leaves.find((l) => fromDbDate(l.startDate) <= date && fromDbDate(l.endDate) >= date);
    return { date, plan: { shiftName: plan.shift?.name ?? null, isHoliday: plan.isHoliday, holidayName: plan.holidayName, isRestDay: !plan.shift }, record: byDate.get(date) ?? null, leave: leave ? `${leave.leaveType.name}${leave.dayPortion !== "FULL" ? ` (${leave.dayPortion})` : ""}` : null };
  });
  const totals = {
    workedMinutes: records.reduce((a, r) => a + r.workedMinutes, 0),
    overtimeMinutes: records.reduce((a, r) => a + r.overtimeMinutes, 0),
    lateDays: records.filter((r) => r.status === "LATE").length,
    absentDays: records.filter((r) => r.status === "ABSENT").length,
    presentDays: records.filter((r) => r.clockInAt).length,
  };
  return { days, totals };
}

export async function listAttendance(
  ctx: AuthContext,
  f: { date?: ISODate; from?: ISODate; to?: ISODate; departmentId?: string; status?: string; q?: string; page: number; pageSize: number },
) {
  const scope = await resolveScope(ctx, ATTENDANCE_VIEW);
  if (scope.kind === "ids" && !scope.ids.length) return { rows: [], total: 0 };
  const from = f.date ?? f.from ?? todayISO();
  const to = f.date ?? f.to ?? from;
  const where: Prisma.AttendanceRecordWhereInput = {
    ...scopeWhere(scope),
    workDate: { gte: toDbDate(from), lte: toDbDate(to) },
    ...(f.status ? { status: f.status as AttendanceStatus } : {}),
    employee: {
      deletedAt: null,
      ...(f.departmentId ? { departmentId: f.departmentId } : {}),
      ...(f.q ? { OR: [{ firstName: { contains: f.q, mode: "insensitive" } }, { lastName: { contains: f.q, mode: "insensitive" } }, { employeeNo: { contains: f.q, mode: "insensitive" } }] } : {}),
    },
  };
  const [rows, total] = await Promise.all([
    db.attendanceRecord.findMany({
      where,
      orderBy: [{ workDate: "desc" }, { clockInAt: "asc" }],
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
      include: { employee: { select: { id: true, employeeNo: true, firstName: true, lastName: true, department: { select: { name: true } } } }, shift: { select: { name: true } } },
    }),
    db.attendanceRecord.count({ where }),
  ]);
  return { rows, total };
}

export async function attendanceSummary(ctx: AuthContext, date: ISODate) {
  const scope = await resolveScope(ctx, ATTENDANCE_VIEW);
  const empWhere: Prisma.EmployeeWhereInput = { deletedAt: null, status: { in: ["ACTIVE", "PROBATION", "ON_LEAVE"] }, ...(scope.kind === "ids" ? { id: { in: scope.ids } } : {}) };
  const [headcount, groups] = await Promise.all([
    db.employee.count({ where: empWhere }),
    db.attendanceRecord.groupBy({ by: ["status"], where: { workDate: toDbDate(date), employee: empWhere }, _count: true }),
  ]);
  const c = Object.fromEntries(groups.map((g) => [g.status, g._count])) as Record<string, number>;
  return { headcount, present: (c.PRESENT ?? 0) + (c.LATE ?? 0) + (c.HALF_DAY ?? 0), late: c.LATE ?? 0, absent: c.ABSENT ?? 0, onLeave: c.ON_LEAVE ?? 0, pendingCorrection: c.PENDING_CORRECTION ?? 0 };
}

// ─────────────────────────── Corrections ───────────────────────────

function toInstant(date: ISODate, hhmm: string | null, nextDay = false): Date | null {
  if (!hhmm) return null;
  return zonedInstant(nextDay ? addDaysISO(date, 1) : date, hhmm);
}

export async function requestCorrection(ctx: AuthContext, input: z.infer<typeof correctionSchema>, now: Date = new Date()) {
  assertCan(ctx, "attendance.clock");
  const employeeId = assertEmployeeLinked(ctx);
  if (input.workDate > businessDateOf(now)) throw new DomainError("You cannot correct a future date.");
  const reqIn = toInstant(input.workDate, input.clockIn);
  const reqOut = toInstant(input.workDate, input.clockOut, input.clockOutNextDay);
  if (reqOut && reqOut > now) throw new DomainError("Corrected clock-out cannot be in the future.");
  return db.$transaction(async (tx) => {
    const rec = await tx.attendanceRecord.findUnique({ where: { employeeId_workDate: { employeeId, workDate: toDbDate(input.workDate) } } });
    const finalIn = reqIn ?? rec?.clockInAt ?? null;
    const finalOut = reqOut ?? rec?.clockOutAt ?? null;
    if (finalIn && finalOut && finalOut <= finalIn) throw new DomainError("Clock-out must be after clock-in.");
    const pending = await tx.attendanceAdjustment.findFirst({ where: { employeeId, workDate: toDbDate(input.workDate), status: "PENDING" } });
    if (pending) throw new DomainError("A correction for this date is already pending review.");
    let record = rec;
    if (!record) {
      const plan = await resolveDayPlan(employeeId, input.workDate, tx);
      record = await tx.attendanceRecord.create({ data: { employeeId, workDate: toDbDate(input.workDate), shiftId: plan.shift?.id ?? null, status: "PENDING_CORRECTION" } });
    } else {
      await tx.attendanceRecord.update({ where: { id: record.id }, data: { status: "PENDING_CORRECTION" } });
    }
    const adj = await tx.attendanceAdjustment.create({
      data: {
        attendanceRecordId: record.id,
        employeeId,
        workDate: toDbDate(input.workDate),
        type: "CORRECTION_REQUEST",
        previousClockIn: record.clockInAt,
        previousClockOut: record.clockOutAt,
        requestedClockIn: reqIn,
        requestedClockOut: reqOut,
        reason: input.reason,
        requestedById: ctx.userId,
      },
    });
    const emp = await tx.employee.findUniqueOrThrow({ where: { id: employeeId }, select: { firstName: true, lastName: true, managerId: true } });
    const reviewers = [await userIdOfEmployee(tx, emp.managerId), ...(await userIdsWithPermission(tx, "attendance.correction.review.all", ctx.userId))];
    await notify(tx, reviewers, {
      type: "ATTENDANCE_CORRECTION_REQUESTED",
      title: "Attendance correction requested",
      body: `${emp.firstName} ${emp.lastName} requested a correction for ${input.workDate}.`,
      link: "/approvals",
    });
    await audit(tx, ctx, { category: "WORKFLOW", action: "ATTENDANCE_CORRECTION_REQUESTED", entityType: "AttendanceAdjustment", entityId: adj.id, summary: `Correction requested for ${input.workDate}: ${input.reason}`, raw: true });
    return adj;
  });
}

export async function listCorrections(ctx: AuthContext, status: "PENDING" | "ALL" = "PENDING") {
  const scope = await resolveScope(ctx, { all: "attendance.correction.review.all", team: "attendance.correction.review.team" }, { includeSelf: true });
  return db.attendanceAdjustment.findMany({
    where: { ...scopeWhere(scope), type: "CORRECTION_REQUEST", ...(status === "PENDING" ? { status: "PENDING" } : {}) },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { employee: { select: { id: true, firstName: true, lastName: true, employeeNo: true } } },
  });
}

export async function reviewCorrection(ctx: AuthContext, id: string, approve: boolean, note: string | null) {
  return db.$transaction(async (tx) => {
    const adj = await tx.attendanceAdjustment.findUnique({ where: { id } });
    if (!adj) throw new NotFoundError("Correction request");
    if (adj.status !== "PENDING") throw new DomainError("This request has already been reviewed.");
    if (adj.employeeId === ctx.employeeId) throw new ForbiddenError("You cannot review your own correction.");
    if (!can(ctx, "attendance.correction.review.all")) {
      assertCan(ctx, "attendance.correction.review.team");
      const team = ctx.employeeId ? await managedEmployeeIds(ctx.employeeId, tx) : [];
      if (!team.includes(adj.employeeId)) throw new ForbiddenError("This employee is outside your team.");
    }
    if (!approve && !note) throw new DomainError("Please give a reason for rejecting.");
    await tx.attendanceAdjustment.update({ where: { id }, data: { status: approve ? "APPROVED" : "REJECTED", reviewedById: ctx.userId, reviewedAt: new Date(), reviewNote: note } });
    const rec = adj.attendanceRecordId ? await tx.attendanceRecord.findUnique({ where: { id: adj.attendanceRecordId } }) : null;
    if (rec) {
      const workDate = fromDbDate(adj.workDate);
      const newIn = approve ? (adj.requestedClockIn ?? rec.clockInAt) : rec.clockInAt;
      const newOut = approve ? (adj.requestedClockOut ?? rec.clockOutAt) : rec.clockOutAt;
      await applyTimes(tx, rec.id, rec.employeeId, workDate, newIn, newOut, approve);
    }
    await notify(tx, [adj.requestedById], {
      type: approve ? "ATTENDANCE_CORRECTION_APPROVED" : "ATTENDANCE_CORRECTION_REJECTED",
      title: `Attendance correction ${approve ? "approved" : "rejected"}`,
      body: `Your correction for ${fromDbDate(adj.workDate)} was ${approve ? "approved" : "rejected"}${note ? `: ${note}` : "."}`,
      link: "/attendance",
    });
    await audit(tx, ctx, { category: "WORKFLOW", action: approve ? "ATTENDANCE_CORRECTION_APPROVED" : "ATTENDANCE_CORRECTION_REJECTED", entityType: "AttendanceAdjustment", entityId: id, summary: `${approve ? "Approved" : "Rejected"} correction for ${fromDbDate(adj.workDate)}`, changes: { previousClockIn: adj.previousClockIn, previousClockOut: adj.previousClockOut, requestedClockIn: adj.requestedClockIn, requestedClockOut: adj.requestedClockOut, note }, raw: true });
  });
}

async function applyTimes(tx: Tx, recordId: string, employeeId: string, workDate: ISODate, clockIn: Date | null, clockOut: Date | null, byAdjustment: boolean) {
  const { plan, calc } = await recompute(tx, employeeId, workDate, clockIn, clockOut);
  const onLeave = await tx.leaveRequest.count({ where: { employeeId, status: "APPROVED", dayPortion: "FULL", startDate: { lte: toDbDate(workDate) }, endDate: { gte: toDbDate(workDate) } } });
  await tx.attendanceRecord.update({
    where: { id: recordId },
    data: {
      shiftId: plan.shift?.id ?? null,
      scheduledStart: calc.scheduledStart,
      scheduledEnd: calc.scheduledEnd,
      clockInAt: clockIn,
      clockOutAt: clockOut,
      ...(byAdjustment ? { clockInSource: clockIn ? "HR_ADJUSTMENT" : null, clockOutSource: clockOut ? "HR_ADJUSTMENT" : null } : {}),
      workedMinutes: calc.workedMinutes,
      breakMinutes: calc.breakMinutes,
      lateMinutes: calc.lateMinutes,
      earlyLeaveMinutes: calc.earlyLeaveMinutes,
      overtimeMinutes: calc.overtimeMinutes,
      status: !clockIn && onLeave ? "ON_LEAVE" : !clockIn && (plan.isHoliday || !plan.shift) ? (plan.isHoliday ? "HOLIDAY" : "REST_DAY") : calc.status,
    },
  });
}

/** HR direct adjustment — mandatory reason, always audit-logged with before/after. */
export async function hrAdjustAttendance(ctx: AuthContext, input: z.infer<typeof hrAdjustmentSchema>) {
  assertCan(ctx, "attendance.manage");
  if (input.employeeId === ctx.employeeId) throw new ForbiddenError("You cannot adjust your own attendance. Ask another administrator.");
  return db.$transaction(async (tx) => {
    const emp = await tx.employee.findFirst({ where: { id: input.employeeId, deletedAt: null } });
    if (!emp) throw new NotFoundError("Employee");
    const newIn = toInstant(input.workDate, input.clockIn);
    const newOut = toInstant(input.workDate, input.clockOut, input.clockOutNextDay);
    if (newIn && newOut && newOut <= newIn) throw new DomainError("Clock-out must be after clock-in.");
    let rec = await tx.attendanceRecord.findUnique({ where: { employeeId_workDate: { employeeId: input.employeeId, workDate: toDbDate(input.workDate) } } });
    if (!rec) rec = await tx.attendanceRecord.create({ data: { employeeId: input.employeeId, workDate: toDbDate(input.workDate), status: "ABSENT" } });
    await tx.attendanceAdjustment.updateMany({ where: { attendanceRecordId: rec.id, status: "PENDING" }, data: { status: "CANCELLED", reviewNote: "Superseded by HR adjustment", reviewedById: ctx.userId, reviewedAt: new Date() } });
    const adj = await tx.attendanceAdjustment.create({
      data: {
        attendanceRecordId: rec.id,
        employeeId: input.employeeId,
        workDate: toDbDate(input.workDate),
        type: "HR_ADJUSTMENT",
        previousClockIn: rec.clockInAt,
        previousClockOut: rec.clockOutAt,
        requestedClockIn: newIn,
        requestedClockOut: newOut,
        reason: input.reason,
        status: "APPROVED",
        requestedById: ctx.userId,
        reviewedById: ctx.userId,
        reviewedAt: new Date(),
      },
    });
    await applyTimes(tx, rec.id, input.employeeId, input.workDate, newIn, newOut, true);
    await audit(tx, ctx, {
      category: "WORKFLOW",
      action: "ATTENDANCE_ADJUSTED",
      entityType: "AttendanceRecord",
      entityId: rec.id,
      summary: `Adjusted attendance of ${emp.firstName} ${emp.lastName} on ${input.workDate}: ${input.reason}`,
      changes: { before: { clockIn: rec.clockInAt, clockOut: rec.clockOutAt }, after: { clockIn: newIn, clockOut: newOut }, reason: input.reason },
      raw: true,
    });
    return adj;
  });
}

/**
 * Close a past business day: create ABSENT / ON_LEAVE records for scheduled employees with no
 * attendance. Idempotent.
 */
export async function finalizeDay(ctx: AuthContext | null, date: ISODate, client: DbOrTx = db) {
  if (ctx) assertCan(ctx, "attendance.manage");
  if (date >= todayISO()) throw new DomainError("Only past days can be finalised.");
  const employees = await client.employee.findMany({
    where: { deletedAt: null, status: { in: ["ACTIVE", "PROBATION", "ON_LEAVE"] }, joinDate: { lte: toDbDate(date) } },
    select: { id: true },
  });
  const existing = new Set(
    (await client.attendanceRecord.findMany({ where: { workDate: toDbDate(date) }, select: { employeeId: true } })).map((r) => r.employeeId),
  );
  let created = 0;
  for (const e of employees) {
    if (existing.has(e.id)) continue;
    const plan = await resolveDayPlan(e.id, date, client);
    if (!plan.shift || plan.isHoliday) continue;
    const leave = await client.leaveRequest.findFirst({ where: { employeeId: e.id, status: "APPROVED", startDate: { lte: toDbDate(date) }, endDate: { gte: toDbDate(date) } } });
    await client.attendanceRecord.create({
      data: { employeeId: e.id, workDate: toDbDate(date), shiftId: plan.shift.id, status: leave ? (leave.dayPortion === "FULL" ? "ON_LEAVE" : "HALF_DAY") : "ABSENT", clockInSource: "SYSTEM" },
    });
    created++;
  }
  if (ctx) await audit(client, ctx, { category: "WORKFLOW", action: "ATTENDANCE_DAY_FINALISED", entityType: "AttendanceRecord", summary: `Finalised ${date}: ${created} absence/leave record(s) created`, raw: true });
  return created;
}

// ─────────────────────────── Overtime ───────────────────────────

export async function requestOvertime(ctx: AuthContext, input: z.infer<typeof overtimeRequestSchema>) {
  assertCan(ctx, "overtime.request");
  const employeeId = assertEmployeeLinked(ctx);
  const settings = await getSetting("attendance");
  return db.$transaction(async (tx) => {
    const rec = await tx.attendanceRecord.findUnique({ where: { employeeId_workDate: { employeeId, workDate: toDbDate(input.workDate) } } });
    if (!rec?.clockOutAt) throw new DomainError("Overtime can only be claimed for a day with a completed clock-in and clock-out.");
    const claimed = await tx.overtimeRecord.aggregate({ where: { employeeId, workDate: rec.workDate, status: { notIn: ["REJECTED", "CANCELLED"] } }, _sum: { minutes: true } });
    const available = rec.overtimeMinutes - (claimed._sum.minutes ?? 0);
    if (input.minutes > available) throw new DomainError(`Only ${Math.max(0, available)} minute(s) of recorded overtime are available to claim for ${input.workDate}.`);
    const plan = await resolveDayPlan(employeeId, input.workDate, tx);
    const dayType = plan.isHoliday ? "PUBLIC_HOLIDAY" : !plan.shift ? "REST_DAY" : "NORMAL";
    const emp = await tx.employee.findUniqueOrThrow({ where: { id: employeeId }, select: { firstName: true, lastName: true, managerId: true } });
    const hasManager = !!emp.managerId && !!(await userIdOfEmployee(tx, emp.managerId));
    const status = settings.overtimeFlow === "HR_ONLY" || !hasManager ? "PENDING_HR" : "PENDING_MANAGER";
    const ot = await tx.overtimeRecord.create({
      data: { employeeId, attendanceRecordId: rec.id, workDate: rec.workDate, minutes: input.minutes, dayType, rateMultiplier: overtimeMultiplier(dayType).toFixed(2), reason: input.reason, status },
    });
    const to = status === "PENDING_MANAGER" ? [await userIdOfEmployee(tx, emp.managerId)] : await userIdsWithPermission(tx, "overtime.approve.all", ctx.userId);
    await notify(tx, to, { type: "OVERTIME_SUBMITTED", title: "Overtime claim submitted", body: `${emp.firstName} ${emp.lastName} claimed ${(input.minutes / 60).toFixed(2)} h overtime on ${input.workDate}.`, link: "/approvals" });
    await audit(tx, ctx, { category: "WORKFLOW", action: "OVERTIME_REQUESTED", entityType: "OvertimeRecord", entityId: ot.id, summary: `Overtime ${input.minutes} min on ${input.workDate} (${dayType})`, raw: true });
    return ot;
  });
}

export async function listOvertime(ctx: AuthContext, f: { status?: string; mine?: boolean }) {
  if (f.mine) {
    return db.overtimeRecord.findMany({ where: { employeeId: ctx.employeeId ?? "00000000-0000-0000-0000-000000000000" }, orderBy: { workDate: "desc" }, take: 100, include: { employee: { select: { firstName: true, lastName: true, employeeNo: true } } } });
  }
  const scope = await resolveScope(ctx, { all: "overtime.approve.all", team: "overtime.approve.team" });
  return db.overtimeRecord.findMany({
    where: { ...scopeWhere(scope), ...(f.status ? { status: f.status as Prisma.OvertimeRecordWhereInput["status"] } : {}) },
    orderBy: { workDate: "desc" },
    take: 200,
    include: { employee: { select: { id: true, firstName: true, lastName: true, employeeNo: true } } },
  });
}

export async function decideOvertime(ctx: AuthContext, id: string, approve: boolean, note: string | null) {
  const settings = await getSetting("attendance");
  return db.$transaction(async (tx) => {
    const ot = await tx.overtimeRecord.findUnique({ where: { id }, include: { employee: { select: { firstName: true, lastName: true } } } });
    if (!ot) throw new NotFoundError("Overtime claim");
    if (ot.employeeId === ctx.employeeId) throw new ForbiddenError("You cannot approve your own overtime.");
    if (!approve && !note) throw new DomainError("Please give a reason for rejecting.");
    let next: "PENDING_HR" | "APPROVED" | "REJECTED";
    if (ot.status === "PENDING_MANAGER") {
      if (!can(ctx, "overtime.approve.all")) {
        assertCan(ctx, "overtime.approve.team");
        const team = ctx.employeeId ? await managedEmployeeIds(ctx.employeeId, tx) : [];
        if (!team.includes(ot.employeeId)) throw new ForbiddenError("This employee is outside your team.");
      }
      next = !approve ? "REJECTED" : settings.overtimeFlow === "MANAGER_ONLY" || can(ctx, "overtime.approve.all") ? "APPROVED" : "PENDING_HR";
      await tx.overtimeRecord.update({ where: { id }, data: { status: next, managerApprovedById: ctx.userId, managerApprovedAt: new Date(), reviewNote: note, ...(next === "APPROVED" ? { approvedById: ctx.userId, approvedAt: new Date() } : {}) } });
    } else if (ot.status === "PENDING_HR") {
      assertCan(ctx, "overtime.approve.all");
      next = approve ? "APPROVED" : "REJECTED";
      await tx.overtimeRecord.update({ where: { id }, data: { status: next, approvedById: ctx.userId, approvedAt: new Date(), reviewNote: note } });
    } else throw new DomainError("This claim has already been decided.");
    if (next === "PENDING_HR") {
      await notify(tx, await userIdsWithPermission(tx, "overtime.approve.all", ctx.userId), { type: "OVERTIME_SUBMITTED", title: "Overtime awaiting HR approval", body: `${ot.employee.firstName} ${ot.employee.lastName} — ${fromDbDate(ot.workDate)}`, link: "/approvals" });
    } else {
      await notify(tx, [await userIdOfEmployee(tx, ot.employeeId)], { type: "OVERTIME_DECIDED", title: `Overtime ${next === "APPROVED" ? "approved" : "rejected"}`, body: `Your overtime claim for ${fromDbDate(ot.workDate)} was ${next.toLowerCase()}${note ? `: ${note}` : "."}`, link: "/attendance" });
    }
    await audit(tx, ctx, { category: "WORKFLOW", action: `OVERTIME_${next}`, entityType: "OvertimeRecord", entityId: id, summary: `Overtime of ${ot.employee.firstName} ${ot.employee.lastName} on ${fromDbDate(ot.workDate)} → ${next}`, raw: true });
  });
}

export async function cancelOvertime(ctx: AuthContext, id: string) {
  const ot = await db.overtimeRecord.findUnique({ where: { id } });
  if (!ot || ot.employeeId !== ctx.employeeId) throw new NotFoundError("Overtime claim");
  if (!["PENDING_MANAGER", "PENDING_HR"].includes(ot.status)) throw new DomainError("Only pending claims can be cancelled.");
  await db.overtimeRecord.update({ where: { id }, data: { status: "CANCELLED" } });
  await audit(db, ctx, { category: "WORKFLOW", action: "OVERTIME_CANCELLED", entityType: "OvertimeRecord", entityId: id, summary: "Cancelled own overtime claim" });
}

// ─────────────────────────── Configuration ───────────────────────────

export async function saveShift(ctx: AuthContext, input: z.infer<typeof shiftSchema>) {
  assertCan(ctx, "attendance.configure");
  const { id, ...data } = input;
  const s = id ? await db.shift.update({ where: { id }, data }) : await db.shift.create({ data });
  await audit(db, ctx, { category: "SYSTEM", action: id ? "SHIFT_UPDATED" : "SHIFT_CREATED", entityType: "Shift", entityId: s.id, summary: `${id ? "Updated" : "Created"} shift ${s.name} (${s.startTime}–${s.endTime})`, changes: data, raw: true });
  return s;
}

export async function saveSchedule(ctx: AuthContext, input: z.infer<typeof scheduleSchema>) {
  assertCan(ctx, "attendance.configure");
  return db.$transaction(async (tx) => {
    if (input.isDefault) await tx.workSchedule.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
    const data = { code: input.code, name: input.name, description: input.description || null, isDefault: input.isDefault };
    const s = input.id ? await tx.workSchedule.update({ where: { id: input.id }, data }) : await tx.workSchedule.create({ data });
    await tx.workScheduleDay.deleteMany({ where: { scheduleId: s.id } });
    await tx.workScheduleDay.createMany({ data: input.days.map((d) => ({ scheduleId: s.id, dayOfWeek: d.dayOfWeek, shiftId: d.shiftId })) });
    await audit(tx, ctx, { category: "SYSTEM", action: input.id ? "SCHEDULE_UPDATED" : "SCHEDULE_CREATED", entityType: "WorkSchedule", entityId: s.id, summary: `${input.id ? "Updated" : "Created"} work schedule ${s.name}`, changes: input, raw: true });
    return s;
  });
}

export async function saveHoliday(ctx: AuthContext, input: z.infer<typeof holidaySchema>) {
  assertCan(ctx, "attendance.configure");
  const data = { date: toDbDate(input.date), name: input.name, type: input.type };
  const h = input.id ? await db.holiday.update({ where: { id: input.id }, data }) : await db.holiday.create({ data });
  await audit(db, ctx, { category: "SYSTEM", action: input.id ? "HOLIDAY_UPDATED" : "HOLIDAY_CREATED", entityType: "Holiday", entityId: h.id, summary: `${input.name} on ${input.date}`, raw: true });
  return h;
}

export async function deleteHoliday(ctx: AuthContext, id: string) {
  assertCan(ctx, "attendance.configure");
  const h = await db.holiday.delete({ where: { id } });
  await audit(db, ctx, { category: "SYSTEM", action: "HOLIDAY_DELETED", entityType: "Holiday", entityId: id, summary: `Removed holiday ${h.name} (${fromDbDate(h.date)})`, raw: true });
}

export async function assignShift(ctx: AuthContext, input: z.infer<typeof shiftAssignmentSchema>) {
  assertCan(ctx, "attendance.configure");
  const rec = await db.shiftAssignment.upsert({
    where: { employeeId_workDate: { employeeId: input.employeeId, workDate: toDbDate(input.workDate) } },
    create: { employeeId: input.employeeId, workDate: toDbDate(input.workDate), shiftId: input.shiftId, note: input.note ?? null, createdById: ctx.userId },
    update: { shiftId: input.shiftId, note: input.note ?? null, createdById: ctx.userId },
  });
  await audit(db, ctx, { category: "SYSTEM", action: "SHIFT_ASSIGNED", entityType: "ShiftAssignment", entityId: rec.id, summary: `Roster override on ${input.workDate}${input.shiftId ? "" : " (rest day)"}`, raw: true });
  return rec;
}
