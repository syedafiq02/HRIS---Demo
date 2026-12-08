"use server";

import { z } from "zod";
import { runAction } from "@/server/action";
import { decisionInput } from "@/lib/validation/common";
import { balanceAdjustSchema, leaveApplySchema, leaveCancelSchema, leavePolicySchema, leaveTypeSchema } from "@/lib/validation/leave";
import { adjustBalance, allocateYear, applyLeave, cancelLeave, decideLeave, saveLeavePolicy, saveLeaveType } from "@/server/services/leave";
import { fromFormFile, storeFile } from "@/server/services/files";

export async function applyLeaveAction(raw: z.input<typeof leaveApplySchema> & { attachment?: unknown }) {
  const attachment = raw?.attachment;
  return runAction(
    leaveApplySchema,
    raw,
    async (i, ctx) => {
      const file = await fromFormFile(attachment);
      const stored = file ? await storeFile(file, { purpose: "LEAVE_ATTACHMENT", ownerEmployeeId: ctx.employeeId, uploadedById: ctx.userId }) : null;
      return applyLeave(ctx, i, stored?.id ?? null).then((r) => r.id);
    },
    { permission: "leave.apply", message: "Leave application submitted" },
  );
}
export async function decideLeaveAction(raw: z.input<typeof decisionInput>) {
  return runAction(decisionInput, raw, (i, ctx) => decideLeave(ctx, i.id, i.approve, i.comment ?? null), { permission: ["leave.approve.team", "leave.approve.hr"], message: "Decision recorded" });
}
export async function cancelLeaveAction(raw: z.input<typeof leaveCancelSchema>) {
  return runAction(leaveCancelSchema, raw, (i, ctx) => cancelLeave(ctx, i.id, i.reason), { message: "Leave cancelled" });
}
export async function adjustBalanceAction(raw: z.input<typeof balanceAdjustSchema>) {
  return runAction(balanceAdjustSchema, raw, (i, ctx) => adjustBalance(ctx, i), { permission: "leave.balance.adjust", message: "Balance adjusted" });
}
export async function allocateYearAction(raw: { year: number }) {
  return runAction(z.object({ year: z.coerce.number().int().min(2000).max(2100) }), raw, (i, ctx) => allocateYear(ctx, i.year), { permission: "leave.balance.adjust", message: "Entitlements allocated" });
}
export async function saveLeaveTypeAction(raw: z.input<typeof leaveTypeSchema>) {
  return runAction(leaveTypeSchema, raw, (i, ctx) => saveLeaveType(ctx, i).then((t) => t.id), { permission: "leave.configure", message: "Leave type saved" });
}
export async function saveLeavePolicyAction(raw: z.input<typeof leavePolicySchema>) {
  return runAction(leavePolicySchema, raw, (i, ctx) => saveLeavePolicy(ctx, i).then((p) => p.id), { permission: "leave.configure", message: "Leave policy saved" });
}
