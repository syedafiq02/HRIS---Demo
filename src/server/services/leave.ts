import type { z } from "zod";
import { db, type DbOrTx, type Tx } from "@/lib/db";
import { jsonStringArray } from "@/lib/json-array";
import { DomainError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { addDaysISO, daysBetweenInclusive, fromDbDate, type ISODate, monthsBetween, todayISO, toDbDate } from "@/lib/time";
import type { LeaveStatus, LeaveType, Prisma } from "@/generated/prisma/client";
import type { balanceAdjustSchema, leaveApplySchema, leavePolicySchema, leaveTypeSchema } from "@/lib/validation/leave";
import { audit } from "../audit";
import { assertCan, assertEmployeeLinked, can, type AuthContext } from "../auth/context";
import { managedEmployeeIds, resolveScope, scopeWhere } from "../auth/scope";
import { notify, userIdOfEmployee, userIdsWithPermission } from "../notify";
import { resolvePlans } from "./attendance";
import { getSetting } from "./settings";

const num = (d: Prisma.Decimal | number | string) => Number(d);
const ACTIVE_LEAVE: LeaveStatus[] = ["PENDING_MANAGER", "PENDING_HR", "APPROVED"];

// ─────────────────────────── Day counting ───────────────────────────

/** Working days a leave consumes, per the employee's schedule, holidays and the leave type rules. */
export async function countLeaveDays(
  employeeId: string,
  type: Pick<LeaveType, "countWeekends" | "countHolidays">,
  start: ISODate,
  end: ISODate,
  portion: "FULL" | "AM" | "PM",
  client: DbOrTx = db,
): Promise<{ days: number; dates: ISODate[] }> {
  const plans = await resolvePlans(employeeId, start, end, client);
  const dates: ISODate[] = [];
  for (const [date, plan] of plans) {
    const workingDay = !!plan.shift;
    if (!type.countWeekends && !workingDay) continue;
    if (!type.countHolidays && plan.isHoliday) continue;
    dates.push(date);
  }
  const days = portion === "FULL" ? dates.length : dates.length ? 0.5 : 0;
  return { days, dates };
}

// ─────────────────────────── Entitlement ───────────────────────────

/** Ensure a balance row exists for the year, computing entitlement from the matching policy. */
export async function ensureBalance(client: DbOrTx, employeeId: string, leaveTypeId: string, year: number) {
  const existing = await client.leaveBalance.findUnique({ where: { employeeId_leaveTypeId_year: { employeeId, leaveTypeId, year } } });
  if (existing) return existing;
  const employee = await client.employee.findUniqueOrThrow({ where: { id: employeeId }, select: { joinDate: true, employmentType: true } });
  const policies = await client.leavePolicy.findMany({ where: { leaveTypeId, isActive: true }, orderBy: { minServiceMonths: "asc" } });
  const join = fromDbDate(employee.joinDate);
  const yearStart = `${year}-01-01`;
  const asAt = join > yearStart ? join : yearStart;
  const service = monthsBetween(join, `${year}-12-31`);
  const policy = policies.find(
    (p) =>
      service >= p.minServiceMonths &&
      (p.maxServiceMonths === null || service < p.maxServiceMonths) &&
      (jsonStringArray(p.employmentTypes).length === 0 || jsonStringArray(p.employmentTypes).includes(employee.employmentType)),
  );
  let entitled = policy ? num(policy.entitlementDays) : 0;
  if (policy?.prorateFirstYear && join.slice(0, 4) === String(year)) {
    const monthsInYear = 12 - Number(asAt.slice(5, 7)) + 1;
    entitled = Math.round(((entitled * monthsInYear) / 12) * 2) / 2;
  }
  const bal = await client.leaveBalance.upsert({
    where: { employeeId_leaveTypeId_year: { employeeId, leaveTypeId, year } },
    create: { employeeId, leaveTypeId, year, entitled: entitled.toFixed(1) },
    update: {},
  });
  if (entitled > 0) {
    await client.leaveTransaction.create({
      data: { employeeId, leaveTypeId, year, type: "ENTITLEMENT", days: entitled.toFixed(1), note: policy ? `Policy: ${policy.name}` : "No policy" },
    });
  }
  return bal;
}

export function available(b: { entitled: Prisma.Decimal | number; carriedForward: Prisma.Decimal | number; adjusted: Prisma.Decimal | number; taken: Prisma.Decimal | number; pending: Prisma.Decimal | number }) {
  return num(b.entitled) + num(b.carriedForward) + num(b.adjusted) - num(b.taken) - num(b.pending);
}

export async function getBalances(ctx: AuthContext, employeeId: string, year: number) {
  if (ctx.employeeId !== employeeId) {
    const scope = await resolveScope(ctx, { all: "leave.view.all", team: "leave.approve.team" });
    if (scope.kind === "ids" && !scope.ids.includes(employeeId)) throw new ForbiddenError();
  }
  const types = await db.leaveType.findMany({ where: { isActive: true, hasBalance: true }, orderBy: { sortOrder: "asc" } });
  const employee = await db.employee.findUniqueOrThrow({ where: { id: employeeId }, select: { gender: true } });
  const out = [];
  for (const t of types) {
    if (t.genderRestriction && t.genderRestriction !== employee.gender) continue;
    const b = await ensureBalance(db, employeeId, t.id, year);
    out.push({ leaveType: t, balance: { entitled: num(b.entitled), carriedForward: num(b.carriedForward), adjusted: num(b.adjusted), taken: num(b.taken), pending: num(b.pending), available: available(b) } });
  }
  return out;
}

// ─────────────────────────── Apply ───────────────────────────

export async function applyLeave(ctx: AuthContext, input: z.infer<typeof leaveApplySchema>, attachmentFileId: string | null = null) {
  assertCan(ctx, "leave.apply");
  const employeeId = assertEmployeeLinked(ctx);
  const settings = await getSetting("leave");
  const today = todayISO();
  if (input.startDate < addDaysISO(today, -settings.allowBackdatedDays)) {
    throw new DomainError(`Leave can be backdated by at most ${settings.allowBackdatedDays} day(s).`);
  }

  if (input.startDate.slice(0, 4) !== input.endDate.slice(0, 4)) {
    throw new DomainError("Leave that crosses into a new year must be applied as two separate applications (balances are per calendar year).");
  }

  return db.$transaction(async (tx) => {
    const type = await tx.leaveType.findFirst({ where: { id: input.leaveTypeId, isActive: true } });
    const employee = await tx.employee.findUniqueOrThrow({ where: { id: employeeId }, select: { firstName: true, lastName: true, gender: true, managerId: true, status: true } });
    if (!type) throw new NotFoundError("Leave type");
    if (type.genderRestriction && type.genderRestriction !== employee.gender) throw new DomainError(`${type.name} is not applicable to you.`);
    if (input.dayPortion !== "FULL" && !type.allowHalfDay) throw new DomainError(`${type.name} cannot be taken as half-day.`);
    if (type.requiresAttachment && !attachmentFileId) throw new DomainError(`${type.name} requires a supporting document.`);
    if (type.minNoticeDays > 0 && input.startDate < addDaysISO(today, type.minNoticeDays)) throw new DomainError(`${type.name} requires at least ${type.minNoticeDays} day(s) notice.`);
    if (type.maxConsecutiveDays && daysBetweenInclusive(input.startDate, input.endDate) > type.maxConsecutiveDays) {
      throw new DomainError(`${type.name} is limited to ${type.maxConsecutiveDays} consecutive day(s).`);
    }

    const { days } = await countLeaveDays(employeeId, type, input.startDate, input.endDate, input.dayPortion, tx);
    if (days <= 0) throw new DomainError("The selected dates contain no working days.");

    const overlap = await tx.leaveRequest.findFirst({
      where: { employeeId, status: { in: ACTIVE_LEAVE }, startDate: { lte: toDbDate(input.endDate) }, endDate: { gte: toDbDate(input.startDate) } },
    });
    if (overlap) throw new DomainError("This leave overlaps with another pending or approved leave application.");

    const year = Number(input.startDate.slice(0, 4));
    if (type.hasBalance) {
      const bal = await ensureBalance(tx, employeeId, type.id, year);
      await tx.$executeRaw`UPDATE leave_balances SET id = id WHERE id = ${bal.id}`; // take the write lock first (like FOR UPDATE)
      const fresh = await tx.leaveBalance.findUniqueOrThrow({ where: { id: bal.id } });
      if (!type.allowNegative && available(fresh) < days) {
        throw new DomainError(`Insufficient ${type.name} balance: ${available(fresh)} day(s) available, ${days} requested.`);
      }
      await tx.leaveBalance.update({ where: { id: bal.id }, data: { pending: { increment: days } } });
    }

    const managerUserId = employee.managerId ? await userIdOfEmployee(tx, employee.managerId) : null;
    const status: LeaveStatus = type.approvalFlow === "HR_ONLY" || !managerUserId ? "PENDING_HR" : "PENDING_MANAGER";
    const req = await tx.leaveRequest.create({
      data: {
        employeeId,
        leaveTypeId: type.id,
        startDate: toDbDate(input.startDate),
        endDate: toDbDate(input.endDate),
        dayPortion: input.dayPortion,
        days: days.toFixed(1),
        reason: input.reason,
        attachmentFileId,
        status,
      },
    });
    const recipients = status === "PENDING_MANAGER" ? [managerUserId] : await userIdsWithPermission(tx, "leave.approve.hr", ctx.userId);
    await notify(tx, recipients, {
      type: "LEAVE_SUBMITTED",
      title: "Leave application awaiting approval",
      body: `${employee.firstName} ${employee.lastName} applied for ${days} day(s) of ${type.name} (${input.startDate}${input.endDate !== input.startDate ? ` – ${input.endDate}` : ""}).`,
      link: "/approvals",
    });
    await audit(tx, ctx, { category: "WORKFLOW", action: "LEAVE_APPLIED", entityType: "LeaveRequest", entityId: req.id, summary: `Applied ${days} day(s) ${type.name} ${input.startDate}→${input.endDate}`, raw: true });
    return req;
  });
}

// ─────────────────────────── Approvals ───────────────────────────

export async function decideLeave(ctx: AuthContext, id: string, approve: boolean, comment: string | null) {
  if (!approve && !comment) throw new DomainError("Please give a reason for rejecting.");
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`UPDATE leave_requests SET id = id WHERE id = ${id}`; // take the write lock first (like FOR UPDATE)
    const req = await tx.leaveRequest.findUnique({ where: { id }, include: { leaveType: true, employee: { select: { firstName: true, lastName: true, managerId: true } } } });
    if (!req) throw new NotFoundError("Leave application");
    if (req.employeeId === ctx.employeeId) throw new ForbiddenError("You cannot approve your own leave.");

    let stage: "MANAGER" | "HR";
    if (req.status === "PENDING_MANAGER") {
      assertCan(ctx, "leave.approve.team");
      const team = ctx.employeeId ? await managedEmployeeIds(ctx.employeeId, tx) : [];
      if (!team.includes(req.employeeId)) throw new ForbiddenError("This employee is outside your team.");
      stage = "MANAGER";
    } else if (req.status === "PENDING_HR") {
      assertCan(ctx, "leave.approve.hr");
      stage = "HR";
    } else throw new DomainError("This application has already been decided.");

    await tx.leaveApproval.create({ data: { leaveRequestId: id, stage, approverId: ctx.userId, decision: approve ? "APPROVED" : "REJECTED", comment } });
    const days = num(req.days);
    const year = req.startDate.getUTCFullYear();
    const employeeUser = await userIdOfEmployee(tx, req.employeeId);
    const label = `${req.leaveType.name} (${fromDbDate(req.startDate)}${req.endDate.getTime() !== req.startDate.getTime() ? ` – ${fromDbDate(req.endDate)}` : ""})`;

    if (!approve) {
      await tx.leaveRequest.update({ where: { id }, data: { status: "REJECTED" } });
      if (req.leaveType.hasBalance) await tx.leaveBalance.update({ where: { employeeId_leaveTypeId_year: { employeeId: req.employeeId, leaveTypeId: req.leaveTypeId, year } }, data: { pending: { decrement: days } } });
      await notify(tx, [employeeUser], { type: "LEAVE_REJECTED", title: "Leave rejected", body: `Your ${label} was rejected: ${comment}`, link: "/leave" });
      await audit(tx, ctx, { category: "WORKFLOW", action: "LEAVE_REJECTED", entityType: "LeaveRequest", entityId: id, summary: `${stage} rejected ${req.employee.firstName} ${req.employee.lastName}'s ${label}: ${comment}`, raw: true });
      return "REJECTED" as const;
    }

    const final = stage === "HR" || req.leaveType.approvalFlow === "MANAGER_ONLY";
    if (!final) {
      await tx.leaveRequest.update({ where: { id }, data: { status: "PENDING_HR" } });
      await notify(tx, await userIdsWithPermission(tx, "leave.approve.hr", ctx.userId), { type: "LEAVE_SUBMITTED", title: "Leave awaiting HR approval", body: `${req.employee.firstName} ${req.employee.lastName}'s ${label} was approved by their manager.`, link: "/approvals" });
      await notify(tx, [employeeUser], { type: "LEAVE_APPROVED", title: "Leave approved by manager", body: `Your ${label} was approved by your manager and is now with HR for final approval.`, link: "/leave" });
      await audit(tx, ctx, { category: "WORKFLOW", action: "LEAVE_MANAGER_APPROVED", entityType: "LeaveRequest", entityId: id, summary: `Manager approved ${req.employee.firstName} ${req.employee.lastName}'s ${label}`, raw: true });
      return "PENDING_HR" as const;
    }

    await finaliseApproval(tx, req.id);
    await notify(tx, [employeeUser], { type: "LEAVE_APPROVED", title: "Leave approved", body: `Your ${label} has been approved.`, link: "/leave" });
    await audit(tx, ctx, { category: "WORKFLOW", action: "LEAVE_APPROVED", entityType: "LeaveRequest", entityId: id, summary: `Final approval of ${req.employee.firstName} ${req.employee.lastName}'s ${label}`, raw: true });
    return "APPROVED" as const;
  });
}

/** Final approval: deduct balance (only now), record the transaction, and mark attendance as on-leave. */
async function finaliseApproval(tx: Tx, requestId: string) {
  const req = await tx.leaveRequest.findUniqueOrThrow({ where: { id: requestId }, include: { leaveType: true } });
  const days = num(req.days);
  const year = req.startDate.getUTCFullYear();
  if (req.leaveType.hasBalance) {
    const bal = await tx.leaveBalance.findUniqueOrThrow({ where: { employeeId_leaveTypeId_year: { employeeId: req.employeeId, leaveTypeId: req.leaveTypeId, year } } });
    const afterTaken = available({ ...bal, pending: num(bal.pending) - days }) - days;
    if (!req.leaveType.allowNegative && afterTaken < 0) throw new DomainError("Insufficient balance to approve this leave.");
    await tx.leaveBalance.update({ where: { id: bal.id }, data: { pending: { decrement: days }, taken: { increment: days } } });
  }
  await tx.leaveTransaction.create({ data: { employeeId: req.employeeId, leaveTypeId: req.leaveTypeId, year, leaveRequestId: req.id, type: "DEDUCTION", days: (-days).toFixed(1), note: "Approved leave" } });
  await tx.leaveRequest.update({ where: { id: req.id }, data: { status: "APPROVED" } });
  if (req.dayPortion === "FULL") {
    const { dates } = await countLeaveDays(req.employeeId, req.leaveType, fromDbDate(req.startDate), fromDbDate(req.endDate), "FULL", tx);
    for (const d of dates) {
      const existing = await tx.attendanceRecord.findUnique({ where: { employeeId_workDate: { employeeId: req.employeeId, workDate: toDbDate(d) } } });
      if (!existing) await tx.attendanceRecord.create({ data: { employeeId: req.employeeId, workDate: toDbDate(d), status: "ON_LEAVE", remarks: req.leaveType.name } });
      else if (!existing.clockInAt) await tx.attendanceRecord.update({ where: { id: existing.id }, data: { status: "ON_LEAVE", remarks: req.leaveType.name } });
    }
  }
}

export async function cancelLeave(ctx: AuthContext, id: string, reason: string) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`UPDATE leave_requests SET id = id WHERE id = ${id}`; // take the write lock first (like FOR UPDATE)
    const req = await tx.leaveRequest.findUnique({ where: { id }, include: { leaveType: true, employee: { select: { firstName: true, lastName: true, managerId: true } } } });
    if (!req) throw new NotFoundError("Leave application");
    const isOwner = req.employeeId === ctx.employeeId;
    const isHr = can(ctx, "leave.approve.hr");
    if (!isOwner && !isHr) throw new ForbiddenError();
    if (!ACTIVE_LEAVE.includes(req.status)) throw new DomainError("Only pending or approved leave can be cancelled.");
    if (req.status === "APPROVED" && !isHr && fromDbDate(req.startDate) <= todayISO()) {
      throw new DomainError("Leave that has already started can only be cancelled by HR.");
    }
    const days = num(req.days);
    const year = req.startDate.getUTCFullYear();
    if (req.leaveType.hasBalance) {
      const where = { employeeId_leaveTypeId_year: { employeeId: req.employeeId, leaveTypeId: req.leaveTypeId, year } };
      if (req.status === "APPROVED") await tx.leaveBalance.update({ where, data: { taken: { decrement: days } } });
      else await tx.leaveBalance.update({ where, data: { pending: { decrement: days } } });
    }
    if (req.status === "APPROVED") {
      await tx.leaveTransaction.create({ data: { employeeId: req.employeeId, leaveTypeId: req.leaveTypeId, year, leaveRequestId: req.id, type: "REVERSAL", days: days.toFixed(1), note: `Cancelled: ${reason}`, createdById: ctx.userId } });
      await tx.attendanceRecord.deleteMany({ where: { employeeId: req.employeeId, status: "ON_LEAVE", clockInAt: null, workDate: { gte: req.startDate, lte: req.endDate } } });
    }
    await tx.leaveRequest.update({ where: { id }, data: { status: "CANCELLED", cancelReason: reason, cancelledAt: new Date() } });
    const notifyIds = isOwner ? [req.status === "PENDING_MANAGER" || req.status === "APPROVED" ? await userIdOfEmployee(tx, req.employee.managerId) : null] : [await userIdOfEmployee(tx, req.employeeId)];
    await notify(tx, notifyIds, { type: "LEAVE_CANCELLED", title: "Leave cancelled", body: `${req.employee.firstName} ${req.employee.lastName}'s ${req.leaveType.name} from ${fromDbDate(req.startDate)} was cancelled: ${reason}`, link: isOwner ? "/approvals" : "/leave" });
    await audit(tx, ctx, { category: "WORKFLOW", action: "LEAVE_CANCELLED", entityType: "LeaveRequest", entityId: id, summary: `Cancelled ${req.leaveType.name} (${fromDbDate(req.startDate)}): ${reason}`, raw: true });
  });
}

// ─────────────────────────── Queries ───────────────────────────

const requestInclude = {
  leaveType: { select: { id: true, name: true, color: true, code: true } },
  employee: { select: { id: true, employeeNo: true, firstName: true, lastName: true, department: { select: { name: true } } } },
  approvals: { include: { approver: { select: { name: true } } }, orderBy: { decidedAt: "asc" as const } },
  attachment: { select: { id: true, originalName: true } },
} satisfies Prisma.LeaveRequestInclude;

export async function myLeaveRequests(ctx: AuthContext) {
  if (!ctx.employeeId) return [];
  return db.leaveRequest.findMany({ where: { employeeId: ctx.employeeId }, orderBy: { startDate: "desc" }, take: 100, include: requestInclude });
}

/** Items the current user can act on right now. */
export async function approvalQueue(ctx: AuthContext) {
  const or: Prisma.LeaveRequestWhereInput[] = [];
  if (can(ctx, "leave.approve.team") && ctx.employeeId) {
    const team = await managedEmployeeIds(ctx.employeeId);
    if (team.length) or.push({ status: "PENDING_MANAGER", employeeId: { in: team } });
  }
  if (can(ctx, "leave.approve.hr")) or.push({ status: "PENDING_HR" });
  if (!or.length) return [];
  return db.leaveRequest.findMany({
    where: { OR: or, ...(ctx.employeeId ? { NOT: { employeeId: ctx.employeeId } } : {}) },
    orderBy: { startDate: "asc" },
    include: requestInclude,
  });
}

export async function listLeaveRequests(
  ctx: AuthContext,
  f: { status?: string; leaveTypeId?: string; departmentId?: string; from?: ISODate; to?: ISODate; q?: string; page: number; pageSize: number },
) {
  const scope = await resolveScope(ctx, { all: "leave.view.all", team: "leave.approve.team" });
  if (scope.kind === "ids" && !scope.ids.length) return { rows: [], total: 0 };
  const where: Prisma.LeaveRequestWhereInput = {
    ...scopeWhere(scope),
    ...(f.status ? { status: f.status as LeaveStatus } : {}),
    ...(f.leaveTypeId ? { leaveTypeId: f.leaveTypeId } : {}),
    ...(f.from ? { endDate: { gte: toDbDate(f.from) } } : {}),
    ...(f.to ? { startDate: { lte: toDbDate(f.to) } } : {}),
    employee: {
      ...(f.departmentId ? { departmentId: f.departmentId } : {}),
      ...(f.q ? { OR: [{ firstName: { contains: f.q } }, { lastName: { contains: f.q } }, { employeeNo: { contains: f.q } }] } : {}),
    },
  };
  const [rows, total] = await Promise.all([
    db.leaveRequest.findMany({ where, orderBy: { startDate: "desc" }, skip: (f.page - 1) * f.pageSize, take: f.pageSize, include: requestInclude }),
    db.leaveRequest.count({ where }),
  ]);
  return { rows, total };
}

export async function leaveCalendar(ctx: AuthContext, start: ISODate, end: ISODate) {
  const scope = await resolveScope(ctx, { all: "leave.view.all", team: "leave.approve.team" }, { includeSelf: true });
  return db.leaveRequest.findMany({
    where: { ...scopeWhere(scope), status: { in: ["APPROVED", "PENDING_MANAGER", "PENDING_HR"] }, startDate: { lte: toDbDate(end) }, endDate: { gte: toDbDate(start) } },
    orderBy: { startDate: "asc" },
    include: { leaveType: { select: { name: true, color: true } }, employee: { select: { id: true, firstName: true, lastName: true } } },
  });
}

export async function getLeaveTransactions(ctx: AuthContext, employeeId: string, year: number) {
  if (ctx.employeeId !== employeeId) assertCan(ctx, "leave.view.all");
  return db.leaveTransaction.findMany({ where: { employeeId, year }, orderBy: { createdAt: "desc" }, include: { leaveType: { select: { name: true } } } });
}

// ─────────────────────────── Configuration & balances ───────────────────────────

export async function saveLeaveType(ctx: AuthContext, input: z.infer<typeof leaveTypeSchema>) {
  assertCan(ctx, "leave.configure");
  const { id, ...rest } = input;
  const data = { ...rest, description: rest.description || null, genderRestriction: rest.genderRestriction ?? null, maxConsecutiveDays: rest.maxConsecutiveDays ?? null };
  const t = id ? await db.leaveType.update({ where: { id }, data }) : await db.leaveType.create({ data });
  await audit(db, ctx, { category: "SYSTEM", action: id ? "LEAVE_TYPE_UPDATED" : "LEAVE_TYPE_CREATED", entityType: "LeaveType", entityId: t.id, summary: `${id ? "Updated" : "Created"} leave type ${t.name}`, changes: data, raw: true });
  return t;
}

export async function saveLeavePolicy(ctx: AuthContext, input: z.infer<typeof leavePolicySchema>) {
  assertCan(ctx, "leave.configure");
  const { id, ...rest } = input;
  if (rest.maxServiceMonths != null && rest.maxServiceMonths <= rest.minServiceMonths) throw new DomainError("Maximum service must be greater than minimum service.");
  const data = { ...rest, maxServiceMonths: rest.maxServiceMonths ?? null, entitlementDays: rest.entitlementDays.toFixed(1), carryForwardMaxDays: rest.carryForwardMaxDays.toFixed(1) };
  const p = id ? await db.leavePolicy.update({ where: { id }, data }) : await db.leavePolicy.create({ data });
  await audit(db, ctx, { category: "SYSTEM", action: id ? "LEAVE_POLICY_UPDATED" : "LEAVE_POLICY_CREATED", entityType: "LeavePolicy", entityId: p.id, summary: `${id ? "Updated" : "Created"} policy ${p.name}`, changes: data, raw: true });
  return p;
}

export async function adjustBalance(ctx: AuthContext, input: z.infer<typeof balanceAdjustSchema>) {
  assertCan(ctx, "leave.balance.adjust");
  if (input.employeeId === ctx.employeeId) throw new ForbiddenError("You cannot adjust your own leave balance.");
  return db.$transaction(async (tx) => {
    const bal = await ensureBalance(tx, input.employeeId, input.leaveTypeId, input.year);
    if (available(bal) + input.days < 0) throw new DomainError("The adjustment would make the balance negative.");
    await tx.leaveBalance.update({ where: { id: bal.id }, data: { adjusted: { increment: input.days } } });
    await tx.leaveTransaction.create({ data: { employeeId: input.employeeId, leaveTypeId: input.leaveTypeId, year: input.year, type: "ADJUSTMENT", days: input.days.toFixed(1), note: input.note, createdById: ctx.userId } });
    await audit(tx, ctx, { category: "WORKFLOW", action: "LEAVE_BALANCE_ADJUSTED", entityType: "LeaveBalance", entityId: bal.id, summary: `Adjusted balance by ${input.days} day(s): ${input.note}`, raw: true });
  });
}

/** Allocate entitlement for a year (and carry forward unused days per policy). Idempotent per balance. */
export async function allocateYear(ctx: AuthContext, year: number) {
  assertCan(ctx, "leave.balance.adjust");
  const [employees, types] = await Promise.all([
    db.employee.findMany({ where: { deletedAt: null, status: { in: ["ACTIVE", "PROBATION", "ON_LEAVE"] } }, select: { id: true, gender: true } }),
    db.leaveType.findMany({ where: { isActive: true, hasBalance: true }, include: { policies: { where: { isActive: true } } } }),
  ]);
  let created = 0;
  for (const e of employees) {
    for (const t of types) {
      if (t.genderRestriction && t.genderRestriction !== e.gender) continue;
      const exists = await db.leaveBalance.findUnique({ where: { employeeId_leaveTypeId_year: { employeeId: e.id, leaveTypeId: t.id, year } } });
      if (exists) continue;
      await db.$transaction(async (tx) => {
        const bal = await ensureBalance(tx, e.id, t.id, year);
        const prev = await tx.leaveBalance.findUnique({ where: { employeeId_leaveTypeId_year: { employeeId: e.id, leaveTypeId: t.id, year: year - 1 } } });
        const maxCf = Math.max(0, ...t.policies.map((p) => num(p.carryForwardMaxDays)));
        if (prev && maxCf > 0) {
          const cf = Math.min(maxCf, Math.max(0, available(prev)));
          if (cf > 0) {
            await tx.leaveBalance.update({ where: { id: bal.id }, data: { carriedForward: cf.toFixed(1) } });
            await tx.leaveTransaction.create({ data: { employeeId: e.id, leaveTypeId: t.id, year, type: "CARRY_FORWARD", days: cf.toFixed(1), note: `Carried forward from ${year - 1}`, createdById: ctx.userId } });
          }
        }
      });
      created++;
    }
  }
  await audit(db, ctx, { category: "WORKFLOW", action: "LEAVE_YEAR_ALLOCATED", entityType: "LeaveBalance", summary: `Allocated ${year} entitlements: ${created} balance(s) created`, raw: true });
  return created;
}
