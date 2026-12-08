import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { can, type AuthContext } from "../auth/context";
import { managedEmployeeIds } from "../auth/scope";
import { approvalQueue } from "./leave";

const employeeSelect = { select: { id: true, employeeNo: true, firstName: true, lastName: true, department: { select: { name: true } } } } as const;

async function overtimeWhere(ctx: AuthContext, team: string[]): Promise<Prisma.OvertimeRecordWhereInput | null> {
  const or: Prisma.OvertimeRecordWhereInput[] = [];
  if (can(ctx, "overtime.approve.all")) or.push({ status: { in: ["PENDING_MANAGER", "PENDING_HR"] } });
  else if (can(ctx, "overtime.approve.team") && team.length) or.push({ status: "PENDING_MANAGER", employeeId: { in: team } });
  if (!or.length) return null;
  return { OR: or, ...(ctx.employeeId ? { NOT: { employeeId: ctx.employeeId } } : {}) };
}

async function correctionWhere(ctx: AuthContext, team: string[]): Promise<Prisma.AttendanceAdjustmentWhereInput | null> {
  const base: Prisma.AttendanceAdjustmentWhereInput = { status: "PENDING", type: "CORRECTION_REQUEST", ...(ctx.employeeId ? { NOT: { employeeId: ctx.employeeId } } : {}) };
  if (can(ctx, "attendance.correction.review.all")) return base;
  if (can(ctx, "attendance.correction.review.team") && team.length) return { ...base, employeeId: { in: team } };
  return null;
}

/** Everything awaiting the caller's decision (leave, overtime, attendance corrections). */
export async function myApprovals(ctx: AuthContext) {
  const team = ctx.employeeId ? await managedEmployeeIds(ctx.employeeId) : [];
  const otW = await overtimeWhere(ctx, team);
  const corrW = await correctionWhere(ctx, team);
  const leave = await approvalQueue(ctx);
  const overtime = otW ? await db.overtimeRecord.findMany({ where: otW, orderBy: { workDate: "asc" }, take: 200, include: { employee: employeeSelect } }) : [];
  const corrections = corrW ? await db.attendanceAdjustment.findMany({ where: corrW, orderBy: { workDate: "asc" }, take: 200, include: { employee: employeeSelect } }) : [];
  return { leave, overtime, corrections };
}

export async function pendingApprovalCount(ctx: AuthContext): Promise<number> {
  const relevant = ["leave.approve.team", "leave.approve.hr", "overtime.approve.team", "overtime.approve.all", "attendance.correction.review.team", "attendance.correction.review.all"] as const;
  if (!relevant.some((p) => can(ctx, p))) return 0;
  const team = ctx.employeeId ? await managedEmployeeIds(ctx.employeeId) : [];
  const leaveOr: Prisma.LeaveRequestWhereInput[] = [];
  if (can(ctx, "leave.approve.team") && team.length) leaveOr.push({ status: "PENDING_MANAGER", employeeId: { in: team } });
  if (can(ctx, "leave.approve.hr")) leaveOr.push({ status: "PENDING_HR" });
  const notSelf = ctx.employeeId ? { NOT: { employeeId: ctx.employeeId } } : {};
  const leave = leaveOr.length ? await db.leaveRequest.count({ where: { OR: leaveOr, ...notSelf } }) : 0;
  const otW = await overtimeWhere(ctx, team);
  const corrW = await correctionWhere(ctx, team);
  const ot = otW ? await db.overtimeRecord.count({ where: otW }) : 0;
  const corr = corrW ? await db.attendanceAdjustment.count({ where: corrW }) : 0;
  return leave + ot + corr;
}
