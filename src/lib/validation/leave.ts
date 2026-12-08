import { z } from "zod";
import { isoDate, uuid } from "./common";

export const leaveApplySchema = z
  .object({
    leaveTypeId: uuid,
    startDate: isoDate,
    endDate: isoDate,
    dayPortion: z.enum(["FULL", "AM", "PM"]).default("FULL"),
    reason: z.string().trim().min(3, "Please state a reason").max(500),
  })
  .refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "End date must be on or after the start date" })
  .refine((v) => v.dayPortion === "FULL" || v.startDate === v.endDate, { path: ["dayPortion"], message: "Half-day leave must start and end on the same date" })
  .refine((v) => v.startDate.slice(0, 4) === v.endDate.slice(0, 4), { path: ["endDate"], message: "Leave cannot span two calendar years — submit two applications" });

export const leaveTypeSchema = z.object({
  id: z.string().uuid().optional(),
  code: z.string().trim().toUpperCase().min(2).max(8),
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).optional().nullable(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  isPaid: z.boolean(),
  requiresAttachment: z.boolean(),
  allowHalfDay: z.boolean(),
  countWeekends: z.boolean(),
  countHolidays: z.boolean(),
  genderRestriction: z.enum(["MALE", "FEMALE"]).nullable().optional(),
  minNoticeDays: z.coerce.number().int().min(0).max(90),
  maxConsecutiveDays: z.coerce.number().int().min(1).max(365).nullable().optional(),
  allowNegative: z.boolean(),
  hasBalance: z.boolean(),
  approvalFlow: z.enum(["MANAGER_THEN_HR", "MANAGER_ONLY", "HR_ONLY"]),
  isActive: z.boolean(),
});

export const leavePolicySchema = z.object({
  id: z.string().uuid().optional(),
  leaveTypeId: uuid,
  name: z.string().trim().min(2).max(80),
  minServiceMonths: z.coerce.number().int().min(0).max(600),
  maxServiceMonths: z.coerce.number().int().min(1).max(600).nullable().optional(),
  entitlementDays: z.coerce.number().min(0).max(365).multipleOf(0.5),
  carryForwardMaxDays: z.coerce.number().min(0).max(365).multipleOf(0.5),
  prorateFirstYear: z.boolean(),
  employmentTypes: z.array(z.enum(["PERMANENT", "CONTRACT", "TEMPORARY", "PART_TIME", "INTERN"])),
  isActive: z.boolean(),
});

export const balanceAdjustSchema = z.object({
  employeeId: uuid,
  leaveTypeId: uuid,
  year: z.coerce.number().int().min(2000).max(2100),
  days: z.coerce.number().min(-365).max(365).multipleOf(0.5).refine((v) => v !== 0, "Enter a non-zero adjustment"),
  note: z.string().trim().min(5, "Explain the adjustment").max(300),
});

export const leaveCancelSchema = z.object({ id: uuid, reason: z.string().trim().min(3).max(300) });
