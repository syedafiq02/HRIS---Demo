import { z } from "zod";
import { isISODate } from "@/lib/time";

export const isoDate = z.string().refine((v) => isISODate(v), "Enter a valid date");
export const optionalIsoDate = z
  .string()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || isISODate(v), "Enter a valid date");

export const uuid = z.string().uuid("Invalid reference");
export const optionalUuid = z
  .string()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || z.string().uuid().safeParse(v).success, "Invalid reference");

export const optionalText = (max = 500) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

export const money = z.coerce
  .number({ message: "Enter an amount" })
  .min(0, "Amount cannot be negative")
  .max(99_999_999, "Amount is too large")
  .refine((v) => Math.round(v * 100) === Math.round(v * 100 * 1000) / 1000, "At most two decimal places");

export const reason = z.string().trim().min(5, "Please give a reason (at least 5 characters)").max(1000);

export const pageParams = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(5).max(100).default(20),
  q: z.string().trim().max(100).optional(),
});

export const idInput = z.object({ id: uuid });
export const decisionInput = z.object({
  id: uuid,
  approve: z.boolean(),
  comment: z.string().trim().max(1000).optional().nullable(),
});

export type Option = { value: string; label: string };
