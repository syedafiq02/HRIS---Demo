import { z } from "zod";
import { isoDate, money, optionalText, uuid } from "./common";

export const openPeriodSchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100),
  month: z.coerce.number().int().min(1).max(12),
});

export const salaryStructureSchema = z.object({
  employeeId: uuid,
  effectiveFrom: isoDate,
  basicSalary: money.refine((v) => v > 0, "Basic salary must be greater than zero"),
  reason: z.string().trim().min(3).max(200),
  items: z.array(z.object({ componentId: uuid, amount: money.refine((v) => v > 0, "Amount must be greater than zero") })).max(30),
});

export const variableItemSchema = z.object({
  periodId: uuid,
  employeeId: uuid,
  componentId: uuid,
  amount: money.refine((v) => v > 0, "Amount must be greater than zero"),
  note: optionalText(200),
});

export const salaryComponentSchema = z.object({
  id: z.string().uuid().optional(),
  code: z.string().trim().toUpperCase().min(2).max(16).regex(/^[A-Z0-9_]+$/),
  name: z.string().trim().min(2).max(60),
  type: z.enum(["EARNING", "DEDUCTION"]),
  category: z.enum(["FIXED_ALLOWANCE", "VARIABLE_ALLOWANCE", "BONUS", "INCENTIVE", "COMMISSION", "OTHER_DEDUCTION"]),
  epfApplicable: z.boolean(),
  socsoApplicable: z.boolean(),
  eisApplicable: z.boolean(),
  taxable: z.boolean(),
  isAdditionalRemuneration: z.boolean(),
  isActive: z.boolean(),
  description: optionalText(300),
});

export const ruleVersionSchema = z.object({
  code: z.enum(["EPF", "SOCSO", "EIS", "PCB"]),
  version: z.string().trim().min(3).max(40),
  effectiveFrom: isoDate,
  parameters: z.string().min(2, "Parameters JSON is required"),
  sourceReference: z.string().trim().min(5, "Cite the official source").max(500),
  notes: optionalText(1000),
});

export const runActionSchema = z.object({ id: uuid, note: optionalText(500) });
export const reverseRunSchema = z.object({ id: uuid, reason: z.string().trim().min(10, "Explain why the payroll is reversed (min 10 characters)").max(500) });

export const ytdOpeningSchema = z.object({
  employeeId: uuid,
  year: z.coerce.number().int().min(2000).max(2100),
  throughMonth: z.coerce.number().int().min(1).max(12),
  source: z.enum(["PREVIOUS_SYSTEM", "PREVIOUS_EMPLOYER"]),
  normalRemuneration: money,
  additionalRemuneration: money,
  epfEmployee: money,
  pcb: money,
  zakat: money,
  note: z.string().trim().max(300).optional().nullable(),
});
