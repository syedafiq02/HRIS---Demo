import { z } from "zod";
import { db, type DbOrTx } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "../audit";
import { assertCan, type AuthContext } from "../auth/context";

export const SETTINGS_SCHEMAS = {
  "payroll": z.object({
    dailyRateDivisor: z.number().min(20).max(31).default(26),
    normalHoursPerDay: z.number().min(1).max(12).default(8),
    deductAbsence: z.boolean().default(true),
    requireDifferentApprover: z.boolean().default(true),
    payDayOfMonth: z.number().int().min(1).max(31).default(28),
  }),
  "attendance": z.object({
    minOvertimeMinutes: z.number().int().min(0).max(240).default(30),
    breakDeductAfterMinutes: z.number().int().min(0).max(720).default(300),
    allowRemoteClockIn: z.boolean().default(true),
    overtimeFlow: z.enum(["MANAGER_THEN_HR", "MANAGER_ONLY", "HR_ONLY"]).default("MANAGER_THEN_HR"),
  }),
  "leave": z.object({
    allowBackdatedDays: z.number().int().min(0).max(60).default(7),
    autoAllocateOnNewYear: z.boolean().default(true),
  }),
  "notifications": z.object({
    emailEnabled: z.boolean().default(false),
    reminderDaysBeforeReviewDue: z.number().int().min(0).max(30).default(3),
  }),
} as const;

export type SettingKey = keyof typeof SETTINGS_SCHEMAS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS_SCHEMAS)[K]>;

export async function getSetting<K extends SettingKey>(key: K, client: DbOrTx = db): Promise<SettingValue<K>> {
  const row = await client.systemSetting.findUnique({ where: { key } });
  const schema = SETTINGS_SCHEMAS[key];
  const parsed = schema.safeParse(row?.value ?? {});
  return (parsed.success ? parsed.data : schema.parse({})) as SettingValue<K>;
}

export async function updateSetting<K extends SettingKey>(ctx: AuthContext, key: K, value: unknown): Promise<SettingValue<K>> {
  assertCan(ctx, "settings.manage");
  const parsed = SETTINGS_SCHEMAS[key].parse(value) as SettingValue<K>;
  const before = await getSetting(key);
  await db.$transaction(async (tx) => {
    await tx.systemSetting.upsert({
      where: { key },
      create: { key, value: parsed as Prisma.InputJsonValue, updatedById: ctx.userId },
      update: { value: parsed as Prisma.InputJsonValue, updatedById: ctx.userId },
    });
    await audit(tx, ctx, { category: "SYSTEM", action: "SETTINGS_UPDATED", entityType: "SystemSetting", entityId: key, summary: `Updated ${key} settings`, changes: { before, after: parsed }, raw: true });
  });
  return parsed;
}

export async function getCompany(client: DbOrTx = db) {
  const c = await client.company.findFirst();
  if (c) return c;
  return client.company.create({ data: { name: "TTraders Resources", tagline: "Empowering People. Simplifying Work." } });
}

export const companySchema = z.object({
  name: z.string().trim().min(2).max(120),
  legalName: z.string().trim().max(160).optional().nullable(),
  registrationNo: z.string().trim().max(40).optional().nullable(),
  tagline: z.string().trim().max(160).optional().nullable(),
  email: z.string().trim().email().max(120).optional().nullable().or(z.literal("")),
  phone: z.string().trim().max(40).optional().nullable(),
  website: z.string().trim().max(160).optional().nullable(),
  addressLine1: z.string().trim().max(160).optional().nullable(),
  addressLine2: z.string().trim().max(160).optional().nullable(),
  city: z.string().trim().max(80).optional().nullable(),
  state: z.string().trim().max(80).optional().nullable(),
  postcode: z.string().trim().max(10).optional().nullable(),
  timezone: z.string().trim().min(3).max(60),
  currency: z.string().trim().length(3),
  locale: z.string().trim().min(2).max(10),
  dateFormat: z.enum(["dd MMM yyyy", "dd/MM/yyyy", "yyyy-MM-dd", "MMM d, yyyy"]),
  epfEmployerNo: z.string().trim().max(40).optional().nullable(),
  socsoEmployerNo: z.string().trim().max(40).optional().nullable(),
  taxEmployerNo: z.string().trim().max(40).optional().nullable(),
});

export async function updateCompany(ctx: AuthContext, input: z.infer<typeof companySchema>) {
  assertCan(ctx, "settings.manage");
  const current = await getCompany();
  return db.$transaction(async (tx) => {
    const updated = await tx.company.update({ where: { id: current.id }, data: { ...input, email: input.email || null } });
    await audit(tx, ctx, { category: "SYSTEM", action: "COMPANY_UPDATED", entityType: "Company", entityId: current.id, summary: "Updated company profile", changes: input, raw: true });
    return updated;
  });
}

export async function setCompanyLogo(ctx: AuthContext, fileId: string | null) {
  assertCan(ctx, "settings.manage");
  const current = await getCompany();
  await db.company.update({ where: { id: current.id }, data: { logoFileId: fileId } });
  await audit(db, ctx, { category: "SYSTEM", action: "COMPANY_LOGO_UPDATED", entityType: "Company", entityId: current.id, summary: "Updated company logo" });
}
