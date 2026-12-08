import type { z } from "zod";
import { db, type Tx } from "@/lib/db";
import { DomainError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { fromDbDate, todayISO, toDbDate } from "@/lib/time";
import type { cycleSchema, goalProgressSchema, goalSchema, managerReviewSchema, selfAssessmentSchema } from "@/lib/validation/performance";
import { audit } from "../audit";
import { assertCan, can, type AuthContext } from "../auth/context";
import { managedEmployeeIds } from "../auth/scope";
import { notify, userIdOfEmployee } from "../notify";

export const COMPETENCIES = ["Teamwork & collaboration", "Communication", "Ownership & initiative"];

export function ratingLabel(score: number): string {
  if (score >= 4.5) return "Outstanding";
  if (score >= 3.5) return "Exceeds Expectations";
  if (score >= 2.5) return "Meets Expectations";
  if (score >= 1.5) return "Needs Improvement";
  return "Unsatisfactory";
}

/** Weighted average of manager scores (1–5). Goals use their weights; competencies share the remainder. */
export function weightedScore(scores: { weight: number; score: number }[]): number {
  const total = scores.reduce((a, s) => a + s.weight, 0);
  if (total === 0) return scores.reduce((a, s) => a + s.score, 0) / Math.max(1, scores.length);
  return Math.round((scores.reduce((a, s) => a + s.weight * s.score, 0) / total) * 100) / 100;
}

export async function saveCycle(ctx: AuthContext, input: z.infer<typeof cycleSchema>) {
  assertCan(ctx, "performance.manage");
  const { id, ...rest } = input;
  const data = { name: rest.name, periodType: rest.periodType, startDate: toDbDate(rest.startDate), endDate: toDbDate(rest.endDate), selfAssessmentDue: toDbDate(rest.selfAssessmentDue), managerReviewDue: toDbDate(rest.managerReviewDue) };
  const c = id ? await db.performanceCycle.update({ where: { id }, data }) : await db.performanceCycle.create({ data });
  await audit(db, ctx, { category: "WORKFLOW", action: id ? "CYCLE_UPDATED" : "CYCLE_CREATED", entityType: "PerformanceCycle", entityId: c.id, summary: `${id ? "Updated" : "Created"} review cycle ${c.name}` });
  return c;
}

/** Activate a cycle: create a review for every active employee, assigned to their manager. */
export async function activateCycle(ctx: AuthContext, cycleId: string) {
  assertCan(ctx, "performance.manage");
  return db.$transaction(async (tx) => {
    const cycle = await tx.performanceCycle.findUniqueOrThrow({ where: { id: cycleId } });
    if (cycle.status !== "DRAFT") throw new DomainError("Only draft cycles can be activated.");
    const employees = await tx.employee.findMany({ where: { deletedAt: null, status: { in: ["ACTIVE", "PROBATION", "ON_LEAVE"] }, joinDate: { lte: cycle.endDate } }, select: { id: true, managerId: true } });
    for (const e of employees) {
      await tx.performanceReview.upsert({ where: { cycleId_employeeId: { cycleId, employeeId: e.id } }, create: { cycleId, employeeId: e.id, reviewerId: e.managerId }, update: {} });
    }
    await tx.performanceCycle.update({ where: { id: cycleId }, data: { status: "ACTIVE" } });
    const userIds = await tx.user.findMany({ where: { employeeId: { in: employees.map((e) => e.id) }, isActive: true }, select: { id: true } });
    await notify(tx, userIds.map((u) => u.id), { type: "PERFORMANCE_REVIEW", title: `${cycle.name} has started`, body: `Set your goals and complete your self-assessment by ${fromDbDate(cycle.selfAssessmentDue)}.`, link: "/performance" });
    await audit(tx, ctx, { category: "WORKFLOW", action: "CYCLE_ACTIVATED", entityType: "PerformanceCycle", entityId: cycleId, summary: `Activated ${cycle.name}: ${employees.length} review(s) created` });
    return employees.length;
  });
}

export async function closeCycle(ctx: AuthContext, cycleId: string) {
  assertCan(ctx, "performance.manage");
  const c = await db.performanceCycle.update({ where: { id: cycleId }, data: { status: "CLOSED" } });
  await audit(db, ctx, { category: "WORKFLOW", action: "CYCLE_CLOSED", entityType: "PerformanceCycle", entityId: cycleId, summary: `Closed ${c.name}` });
}

async function assertGoalAccess(ctx: AuthContext, employeeId: string, tx: Tx | typeof db = db) {
  if (employeeId === ctx.employeeId && can(ctx, "performance.self")) return;
  if (can(ctx, "performance.manage")) return;
  if (can(ctx, "performance.review.team") && ctx.employeeId && (await managedEmployeeIds(ctx.employeeId, tx)).includes(employeeId)) return;
  throw new ForbiddenError();
}

export async function saveGoal(ctx: AuthContext, input: z.infer<typeof goalSchema>) {
  await assertGoalAccess(ctx, input.employeeId);
  const cycle = await db.performanceCycle.findUniqueOrThrow({ where: { id: input.cycleId } });
  if (cycle.status === "CLOSED") throw new DomainError("This cycle is closed.");
  const review = await db.performanceReview.findUnique({ where: { cycleId_employeeId: { cycleId: input.cycleId, employeeId: input.employeeId } } });
  if (review && review.status !== "SELF_ASSESSMENT") throw new DomainError("Goals are locked once the self-assessment is submitted.");
  const { id, ...rest } = input;
  const data = { ...rest, dueDate: rest.dueDate ? toDbDate(rest.dueDate) : null };
  const others = await db.performanceGoal.aggregate({ where: { employeeId: input.employeeId, cycleId: input.cycleId, status: { not: "CANCELLED" }, ...(id ? { id: { not: id } } : {}) }, _sum: { weight: true } });
  if ((others._sum.weight ?? 0) + input.weight > 100) throw new DomainError(`Goal weights would exceed 100% (currently ${others._sum.weight ?? 0}%).`);
  const g = id ? await db.performanceGoal.update({ where: { id }, data }) : await db.performanceGoal.create({ data: { ...data, createdById: ctx.userId } });
  await audit(db, ctx, { category: "DATA", action: id ? "GOAL_UPDATED" : "GOAL_CREATED", entityType: "PerformanceGoal", entityId: g.id, summary: `${id ? "Updated" : "Set"} goal "${g.title}"` });
  return g;
}

export async function updateGoalProgress(ctx: AuthContext, input: z.infer<typeof goalProgressSchema>) {
  const goal = await db.performanceGoal.findUnique({ where: { id: input.id } });
  if (!goal) throw new NotFoundError("Goal");
  await assertGoalAccess(ctx, goal.employeeId);
  await db.performanceGoal.update({ where: { id: input.id }, data: { progress: input.progress, status: input.status } });
}

export async function getReviewForUser(ctx: AuthContext, reviewId: string) {
  const r = await db.performanceReview.findUnique({
    where: { id: reviewId },
    include: {
      cycle: true,
      employee: { select: { id: true, firstName: true, lastName: true, employeeNo: true, position: { select: { title: true } } } },
      reviewer: { select: { id: true, firstName: true, lastName: true } },
      scores: { orderBy: { criterion: "asc" } },
    },
  });
  if (!r) throw new NotFoundError("Review");
  const isSelf = r.employeeId === ctx.employeeId;
  const isReviewer = !!ctx.employeeId && r.reviewerId === ctx.employeeId;
  const isTeam = can(ctx, "performance.review.team") && !!ctx.employeeId && (await managedEmployeeIds(ctx.employeeId)).includes(r.employeeId);
  if (!isSelf && !isReviewer && !isTeam && !can(ctx, "performance.manage")) throw new ForbiddenError();
  const goals = await db.performanceGoal.findMany({ where: { employeeId: r.employeeId, cycleId: r.cycleId, status: { not: "CANCELLED" } }, orderBy: { createdAt: "asc" } });
  // Employees see the manager's evaluation only once it is complete.
  const hideManager = isSelf && !isReviewer && !["COMPLETED", "ACKNOWLEDGED"].includes(r.status);
  return {
    review: hideManager ? { ...r, managerComments: null, overallScore: null, overallRating: null, scores: r.scores.map((s) => ({ ...s, managerScore: null })) } : r,
    goals,
    access: { isSelf, canManagerReview: (isReviewer || isTeam || can(ctx, "performance.manage")) && !isSelf },
  };
}

function criteriaFor(goals: { id: string; title: string; weight: number }[]) {
  const goalWeight = goals.reduce((a, g) => a + g.weight, 0);
  const remainder = Math.max(0, 100 - goalWeight);
  const per = goals.length ? Math.floor(remainder / COMPETENCIES.length) : Math.floor(100 / COMPETENCIES.length);
  return [...goals.map((g) => ({ criterion: g.title, goalId: g.id, weight: g.weight })), ...COMPETENCIES.map((c) => ({ criterion: c, goalId: null, weight: per }))];
}

export async function reviewCriteria(reviewId: string) {
  const r = await db.performanceReview.findUniqueOrThrow({ where: { id: reviewId } });
  const goals = await db.performanceGoal.findMany({ where: { employeeId: r.employeeId, cycleId: r.cycleId, status: { not: "CANCELLED" } }, orderBy: { createdAt: "asc" } });
  return criteriaFor(goals);
}

export async function submitSelfAssessment(ctx: AuthContext, input: z.infer<typeof selfAssessmentSchema>) {
  assertCan(ctx, "performance.self");
  return db.$transaction(async (tx) => {
    const r = await tx.performanceReview.findUnique({ where: { id: input.reviewId }, include: { cycle: true, employee: { select: { firstName: true, lastName: true } } } });
    if (!r || r.employeeId !== ctx.employeeId) throw new NotFoundError("Review");
    if (r.status !== "SELF_ASSESSMENT") throw new DomainError("Your self-assessment has already been submitted.");
    if (r.cycle.status !== "ACTIVE") throw new DomainError("This review cycle is not active.");
    for (const s of input.scores) {
      await tx.performanceScore.upsert({
        where: { reviewId_criterion: { reviewId: r.id, criterion: s.criterion } },
        create: { reviewId: r.id, criterion: s.criterion, goalId: s.goalId ?? null, weight: s.weight, selfScore: s.score, comment: s.comment },
        update: { selfScore: s.score, weight: s.weight, comment: s.comment },
      });
    }
    await tx.performanceReview.update({ where: { id: r.id }, data: { selfComments: input.comments, selfSubmittedAt: new Date(), status: "MANAGER_REVIEW" } });
    await notify(tx, [await userIdOfEmployee(tx, r.reviewerId)], { type: "PERFORMANCE_REVIEW", title: "Self-assessment submitted", body: `${r.employee.firstName} ${r.employee.lastName} submitted their self-assessment for ${r.cycle.name}.`, link: `/performance/reviews/${r.id}` });
    await audit(tx, ctx, { category: "WORKFLOW", action: "SELF_ASSESSMENT_SUBMITTED", entityType: "PerformanceReview", entityId: r.id, summary: `Self-assessment submitted for ${r.cycle.name}` });
  });
}

export async function submitManagerReview(ctx: AuthContext, input: z.infer<typeof managerReviewSchema>) {
  return db.$transaction(async (tx) => {
    const r = await tx.performanceReview.findUnique({ where: { id: input.reviewId }, include: { cycle: true } });
    if (!r) throw new NotFoundError("Review");
    if (r.employeeId === ctx.employeeId) throw new ForbiddenError("You cannot evaluate yourself.");
    const team = ctx.employeeId ? await managedEmployeeIds(ctx.employeeId, tx) : [];
    const allowed = (can(ctx, "performance.review.team") && (r.reviewerId === ctx.employeeId || team.includes(r.employeeId))) || can(ctx, "performance.manage");
    if (!allowed) throw new ForbiddenError("This employee is outside your team.");
    if (r.status !== "MANAGER_REVIEW") throw new DomainError("The review is not awaiting manager evaluation.");
    for (const s of input.scores) {
      await tx.performanceScore.upsert({
        where: { reviewId_criterion: { reviewId: r.id, criterion: s.criterion } },
        create: { reviewId: r.id, criterion: s.criterion, goalId: s.goalId ?? null, weight: s.weight, managerScore: s.score, comment: s.comment },
        update: { managerScore: s.score, weight: s.weight },
      });
    }
    const score = weightedScore(input.scores.map((s) => ({ weight: s.weight, score: s.score })));
    await tx.performanceReview.update({
      where: { id: r.id },
      data: { managerComments: input.comments, managerSubmittedAt: new Date(), status: "COMPLETED", overallScore: score.toFixed(2), overallRating: ratingLabel(score), reviewerId: r.reviewerId ?? ctx.employeeId },
    });
    await notify(tx, [await userIdOfEmployee(tx, r.employeeId)], { type: "PERFORMANCE_REVIEW", title: "Your performance review is complete", body: `Your ${r.cycle.name} review is ready. Please review and acknowledge it.`, link: `/performance/reviews/${r.id}` });
    await audit(tx, ctx, { category: "WORKFLOW", action: "MANAGER_REVIEW_SUBMITTED", entityType: "PerformanceReview", entityId: r.id, summary: `Manager evaluation submitted (${score.toFixed(2)} — ${ratingLabel(score)})` });
  });
}

export async function acknowledgeReview(ctx: AuthContext, reviewId: string) {
  const r = await db.performanceReview.findUnique({ where: { id: reviewId } });
  if (!r || r.employeeId !== ctx.employeeId) throw new NotFoundError("Review");
  if (r.status !== "COMPLETED") throw new DomainError("Only completed reviews can be acknowledged.");
  await db.performanceReview.update({ where: { id: reviewId }, data: { status: "ACKNOWLEDGED", acknowledgedAt: new Date() } });
  await audit(db, ctx, { category: "WORKFLOW", action: "REVIEW_ACKNOWLEDGED", entityType: "PerformanceReview", entityId: reviewId, summary: "Employee acknowledged review" });
}

/** Send reminders for reviews that are still outstanding close to their due dates. */
export async function sendReviewReminders(ctx: AuthContext, cycleId: string) {
  assertCan(ctx, "performance.manage");
  const cycle = await db.performanceCycle.findUniqueOrThrow({ where: { id: cycleId }, include: { reviews: { where: { status: { in: ["SELF_ASSESSMENT", "MANAGER_REVIEW"] } }, select: { employeeId: true, reviewerId: true, status: true } } } });
  let sent = 0;
  await db.$transaction(async (tx) => {
    for (const r of cycle.reviews) {
      const target = r.status === "SELF_ASSESSMENT" ? r.employeeId : r.reviewerId;
      const uid = await userIdOfEmployee(tx, target);
      if (!uid) continue;
      await notify(tx, [uid], {
        type: "PERFORMANCE_REVIEW",
        title: "Performance review reminder",
        body: r.status === "SELF_ASSESSMENT" ? `Please complete your self-assessment for ${cycle.name} by ${fromDbDate(cycle.selfAssessmentDue)}.` : `A team member's ${cycle.name} review awaits your evaluation (due ${fromDbDate(cycle.managerReviewDue)}).`,
        link: "/performance",
      });
      sent++;
    }
  });
  await audit(db, ctx, { category: "WORKFLOW", action: "REVIEW_REMINDERS_SENT", entityType: "PerformanceCycle", entityId: cycleId, summary: `${sent} reminder(s) sent` });
  return sent;
}

export async function listReviews(ctx: AuthContext, cycleId?: string) {
  const where = cycleId ? { cycleId } : {};
  if (can(ctx, "performance.manage")) {
    return db.performanceReview.findMany({ where, orderBy: { employee: { firstName: "asc" } }, include: { cycle: { select: { name: true } }, employee: { select: { id: true, firstName: true, lastName: true, employeeNo: true, department: { select: { name: true } } } }, reviewer: { select: { firstName: true, lastName: true } } } });
  }
  const team = ctx.employeeId && can(ctx, "performance.review.team") ? await managedEmployeeIds(ctx.employeeId) : [];
  return db.performanceReview.findMany({
    where: { ...where, OR: [{ employeeId: { in: team } }, ...(ctx.employeeId ? [{ reviewerId: ctx.employeeId }] : [])] },
    orderBy: { employee: { firstName: "asc" } },
    include: { cycle: { select: { name: true } }, employee: { select: { id: true, firstName: true, lastName: true, employeeNo: true, department: { select: { name: true } } } }, reviewer: { select: { firstName: true, lastName: true } } },
  });
}

export async function myPerformance(ctx: AuthContext) {
  if (!ctx.employeeId) return { reviews: [], goals: [], activeCycle: null };
  const [reviews, activeCycle] = await Promise.all([
    db.performanceReview.findMany({ where: { employeeId: ctx.employeeId }, orderBy: { cycle: { startDate: "desc" } }, include: { cycle: true } }),
    db.performanceCycle.findFirst({ where: { status: "ACTIVE" }, orderBy: { startDate: "desc" } }),
  ]);
  const goals = activeCycle ? await db.performanceGoal.findMany({ where: { employeeId: ctx.employeeId, cycleId: activeCycle.id }, orderBy: { createdAt: "asc" } }) : [];
  return { reviews, goals, activeCycle };
}

export function isOverdue(due: Date) {
  return fromDbDate(due) < todayISO();
}
