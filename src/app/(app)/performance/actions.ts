"use server";

import { z } from "zod";
import { runAction } from "@/server/action";
import { uuid } from "@/lib/validation/common";
import { cycleSchema, goalProgressSchema, goalSchema, managerReviewSchema, selfAssessmentSchema } from "@/lib/validation/performance";
import { acknowledgeReview, activateCycle, closeCycle, saveCycle, saveGoal, sendReviewReminders, submitManagerReview, submitSelfAssessment, updateGoalProgress } from "@/server/services/performance";

const idOnly = z.object({ id: uuid });

export async function saveCycleAction(raw: z.input<typeof cycleSchema>) {
  return runAction(cycleSchema, raw, (i, ctx) => saveCycle(ctx, i).then((c) => c.id), { permission: "performance.manage", message: "Cycle saved" });
}
export async function activateCycleAction(raw: { id: string }) {
  return runAction(idOnly, raw, (i, ctx) => activateCycle(ctx, i.id), { permission: "performance.manage", message: "Cycle activated; reviews created" });
}
export async function closeCycleAction(raw: { id: string }) {
  return runAction(idOnly, raw, (i, ctx) => closeCycle(ctx, i.id), { permission: "performance.manage", message: "Cycle closed" });
}
export async function remindAction(raw: { id: string }) {
  return runAction(idOnly, raw, (i, ctx) => sendReviewReminders(ctx, i.id), { permission: "performance.manage", message: "Reminders sent" });
}
export async function saveGoalAction(raw: z.input<typeof goalSchema>) {
  return runAction(goalSchema, raw, (i, ctx) => saveGoal(ctx, i).then((g) => g.id), { message: "Goal saved" });
}
export async function goalProgressAction(raw: z.input<typeof goalProgressSchema>) {
  return runAction(goalProgressSchema, raw, (i, ctx) => updateGoalProgress(ctx, i), { message: "Progress updated" });
}
export async function selfAssessmentAction(raw: z.input<typeof selfAssessmentSchema>) {
  return runAction(selfAssessmentSchema, raw, (i, ctx) => submitSelfAssessment(ctx, i), { permission: "performance.self", message: "Self-assessment submitted" });
}
export async function managerReviewAction(raw: z.input<typeof managerReviewSchema>) {
  return runAction(managerReviewSchema, raw, (i, ctx) => submitManagerReview(ctx, i), { permission: ["performance.review.team", "performance.manage"], message: "Evaluation submitted" });
}
export async function acknowledgeAction(raw: { id: string }) {
  return runAction(idOnly, raw, (i, ctx) => acknowledgeReview(ctx, i.id), { message: "Review acknowledged" });
}
