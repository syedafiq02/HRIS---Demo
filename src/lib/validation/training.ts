import { z } from "zod";
import { isoDate, optionalIsoDate, optionalText, uuid } from "./common";

export const programmeSchema = z
  .object({
    id: z.string().uuid().optional(),
    title: z.string().trim().min(3).max(120),
    categoryId: uuid,
    description: z.string().trim().min(10).max(3000),
    provider: optionalText(100),
    trainer: optionalText(100),
    mode: z.enum(["CLASSROOM", "ONLINE", "HYBRID"]),
    location: optionalText(150),
    startDate: isoDate,
    endDate: isoDate,
    durationHours: z.coerce.number().min(0.5).max(1000),
    capacity: z.coerce.number().int().min(1).max(1000),
    cost: z.coerce.number().min(0).max(1_000_000),
    skills: z.string().trim().max(500).default(""),
    isMandatory: z.boolean(),
    hrdfClaimable: z.boolean(),
    status: z.enum(["PLANNED", "OPEN", "IN_PROGRESS", "COMPLETED", "CANCELLED"]),
  })
  .refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "End must be on/after start" });

export const sessionSchema = z.object({
  programmeId: uuid,
  title: z.string().trim().min(2).max(120),
  startsAt: z.string().min(10),
  endsAt: z.string().min(10),
  location: optionalText(150),
});

export const assignSchema = z.object({ programmeId: uuid, employeeIds: z.array(uuid).min(1, "Choose at least one employee") });

export const completeSchema = z.object({
  enrollmentId: uuid,
  status: z.enum(["COMPLETED", "FAILED", "NO_SHOW", "ATTENDED"]),
  score: z.coerce.number().int().min(0).max(100).nullable().optional(),
  feedback: optionalText(1000),
});

export const certificateSchema = z.object({
  employeeId: uuid,
  enrollmentId: z.string().uuid().optional().nullable(),
  title: z.string().trim().min(2).max(150),
  issuer: z.string().trim().min(2).max(100),
  issuedDate: isoDate,
  expiryDate: optionalIsoDate,
  credentialId: optionalText(80),
});
