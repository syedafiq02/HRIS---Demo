import { z } from "zod";
import { isoDate, optionalUuid, reason, uuid } from "./common";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm (24-hour)");
const optionalHhmm = z
  .string()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), "Use HH:mm (24-hour)");

export const clockInSchema = z.object({ workMode: z.enum(["OFFICE", "REMOTE", "FIELD"]).default("OFFICE") });

export const correctionSchema = z
  .object({
    workDate: isoDate,
    clockIn: optionalHhmm,
    clockOut: optionalHhmm,
    clockOutNextDay: z.boolean().default(false),
    reason,
  })
  .refine((v) => v.clockIn || v.clockOut, { message: "Provide a corrected clock-in and/or clock-out time", path: ["clockIn"] });

export const hrAdjustmentSchema = z.object({
  employeeId: uuid,
  workDate: isoDate,
  clockIn: optionalHhmm,
  clockOut: optionalHhmm,
  clockOutNextDay: z.boolean().default(false),
  reason,
});

export const overtimeRequestSchema = z.object({
  workDate: isoDate,
  minutes: z.coerce.number().int().min(15, "Minimum 15 minutes").max(16 * 60),
  reason: z.string().trim().min(5, "Describe the work performed").max(500),
});

export const shiftSchema = z.object({
  id: z.string().uuid().optional(),
  code: z.string().trim().toUpperCase().min(2).max(12),
  name: z.string().trim().min(2).max(60),
  startTime: hhmm,
  endTime: hhmm,
  breakMinutes: z.coerce.number().int().min(0).max(240),
  graceMinutes: z.coerce.number().int().min(0).max(120),
  halfDayMinutes: z.coerce.number().int().min(0).max(720),
  isActive: z.boolean().default(true),
});

export const scheduleSchema = z.object({
  id: z.string().uuid().optional(),
  code: z.string().trim().toUpperCase().min(2).max(12),
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).optional().nullable(),
  isDefault: z.boolean().default(false),
  days: z.array(z.object({ dayOfWeek: z.number().int().min(1).max(7), shiftId: optionalUuid })).length(7),
});

export const holidaySchema = z.object({
  id: z.string().uuid().optional(),
  date: isoDate,
  name: z.string().trim().min(2).max(100),
  type: z.enum(["PUBLIC", "COMPANY"]),
});

export const shiftAssignmentSchema = z.object({
  employeeId: uuid,
  workDate: isoDate,
  shiftId: optionalUuid,
  note: z.string().trim().max(200).optional().nullable(),
});
