import { z } from "zod";
import { isoDate, optionalIsoDate, optionalText, uuid } from "./common";

export const cycleSchema = z
  .object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(3).max(80),
    periodType: z.enum(["QUARTERLY", "SEMI_ANNUAL", "ANNUAL"]),
    startDate: isoDate,
    endDate: isoDate,
    selfAssessmentDue: isoDate,
    managerReviewDue: isoDate,
  })
  .refine((v) => v.endDate > v.startDate, { path: ["endDate"], message: "End must be after start" })
  .refine((v) => v.managerReviewDue >= v.selfAssessmentDue, { path: ["managerReviewDue"], message: "Manager review is due after self-assessment" });

export const goalSchema = z.object({
  id: z.string().uuid().optional(),
  employeeId: uuid,
  cycleId: uuid,
  title: z.string().trim().min(3).max(150),
  description: optionalText(1000),
  kpi: optionalText(200),
  target: optionalText(200),
  weight: z.coerce.number().int().min(0).max(100),
  dueDate: optionalIsoDate,
});

export const goalProgressSchema = z.object({
  id: uuid,
  progress: z.coerce.number().int().min(0).max(100),
  status: z.enum(["NOT_STARTED", "IN_PROGRESS", "COMPLETED", "CANCELLED"]),
});

const scoreEntry = z.object({ criterion: z.string().min(1), goalId: z.string().uuid().nullable().optional(), weight: z.number().int().min(0).max(100), score: z.coerce.number().int().min(1).max(5), comment: optionalText(500) });

export const selfAssessmentSchema = z.object({ reviewId: uuid, comments: z.string().trim().min(10, "Summarise your performance (min 10 characters)").max(5000), scores: z.array(scoreEntry).min(1) });
export const managerReviewSchema = z.object({ reviewId: uuid, comments: z.string().trim().min(10).max(5000), scores: z.array(scoreEntry).min(1) });
