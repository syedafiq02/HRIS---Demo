/**
 * Reference data required by every environment (production included):
 * permissions, system roles, company profile, default settings, statutory rules,
 * salary components, leave types/policies, shifts/schedules.
 * Idempotent — safe to run repeatedly.
 */
import type { Prisma } from "../../src/generated/prisma/client";
import { db } from "../../src/lib/db";
import { ALL_PERMISSIONS, PERMISSIONS, SYSTEM_ROLES } from "../../src/server/auth/permissions";
import { DEFAULT_RULES } from "../../src/server/payroll/defaults";
import { SETTINGS_SCHEMAS } from "../../src/server/services/settings";
import { toDbDate } from "../../src/lib/time";

export async function seedReference() {
  // Permissions & roles
  for (const key of ALL_PERMISSIONS) {
    const p = PERMISSIONS[key];
    await db.permission.upsert({ where: { key }, create: { key, module: p.module, description: p.description }, update: { module: p.module, description: p.description } });
  }
  const perms = await db.permission.findMany();
  const permId = new Map(perms.map((p) => [p.key, p.id]));
  for (const [key, def] of Object.entries(SYSTEM_ROLES)) {
    const role = await db.role.upsert({ where: { key }, create: { key, name: def.name, description: def.description, isSystem: true }, update: { name: def.name, description: def.description, isSystem: true } });
    // System roles always receive their catalogue permissions (new ones added in upgrades included).
    // (SQLite has no skipDuplicates, so insert only the ones the role doesn't have yet.)
    const existing = new Set((await db.rolePermission.findMany({ where: { roleId: role.id }, select: { permissionId: true } })).map((rp) => rp.permissionId));
    const missing = [...new Set(def.permissions)].map((k) => permId.get(k)!).filter((id) => !existing.has(id));
    if (missing.length) await db.rolePermission.createMany({ data: missing.map((permissionId) => ({ roleId: role.id, permissionId })) });
  }

  // Company
  if (!(await db.company.findFirst())) {
    await db.company.create({
      data: {
        name: "TTraders Resources",
        legalName: "TTraders Resources Sdn. Bhd.",
        tagline: "Empowering People. Simplifying Work.",
        timezone: "Asia/Kuala_Lumpur",
        currency: "MYR",
        locale: "en-MY",
        country: "Malaysia",
      },
    });
  }

  // Settings defaults
  for (const key of Object.keys(SETTINGS_SCHEMAS) as (keyof typeof SETTINGS_SCHEMAS)[]) {
    const value = SETTINGS_SCHEMAS[key].parse({});
    await db.systemSetting.upsert({ where: { key }, create: { key, value: value as Prisma.InputJsonValue }, update: {} });
  }

  // Statutory rules
  for (const r of DEFAULT_RULES) {
    const rule = await db.statutoryRule.upsert({ where: { code: r.code }, create: { code: r.code, name: r.name, authority: r.authority, description: r.description }, update: { name: r.name, authority: r.authority, description: r.description } });
    await db.statutoryRuleVersion.upsert({
      where: { ruleId_version: { ruleId: rule.id, version: r.version } },
      create: {
        ruleId: rule.id,
        version: r.version,
        effectiveFrom: toDbDate(r.effectiveFrom),
        parameters: r.parameters as unknown as Prisma.InputJsonValue,
        sourceReference: r.sourceReference,
        notes: "Initial parameters shipped with TTR PeopleHub. Verify against the official schedule before production payroll, then mark as verified.",
        isVerified: false,
      },
      update: {},
    });
  }

  // Salary components
  const components: Prisma.SalaryComponentCreateInput[] = [
    { code: "BASIC", name: "Basic Salary", type: "EARNING", category: "BASIC", isSystem: true, epfApplicable: true, socsoApplicable: true, eisApplicable: true, taxable: true },
    { code: "OT", name: "Overtime", type: "EARNING", category: "OVERTIME", isSystem: true, epfApplicable: false, socsoApplicable: true, eisApplicable: true, taxable: true, description: "Overtime is not EPF wages but is SOCSO/EIS wages." },
    { code: "FIXED_ALW", name: "Fixed Allowance", type: "EARNING", category: "FIXED_ALLOWANCE", epfApplicable: true, socsoApplicable: true, eisApplicable: true, taxable: true },
    { code: "PHONE_ALW", name: "Phone Allowance", type: "EARNING", category: "FIXED_ALLOWANCE", epfApplicable: true, socsoApplicable: true, eisApplicable: true, taxable: true },
    { code: "TRAVEL_ALW", name: "Travelling Allowance", type: "EARNING", category: "FIXED_ALLOWANCE", epfApplicable: false, socsoApplicable: false, eisApplicable: false, taxable: true, description: "Travelling allowance is excluded from EPF and SOCSO wages." },
    { code: "SHIFT_ALW", name: "Shift Allowance", type: "EARNING", category: "VARIABLE_ALLOWANCE", epfApplicable: true, socsoApplicable: true, eisApplicable: true, taxable: true },
    { code: "ATTEND_ALW", name: "Attendance Allowance", type: "EARNING", category: "FIXED_ALLOWANCE", epfApplicable: true, socsoApplicable: true, eisApplicable: true, taxable: true, description: "Monthly perfect-attendance allowance for factory floor staff." },
    { code: "BONUS", name: "Bonus", type: "EARNING", category: "BONUS", epfApplicable: true, socsoApplicable: false, eisApplicable: false, taxable: true, isAdditionalRemuneration: true },
    { code: "INCENTIVE", name: "Incentive", type: "EARNING", category: "INCENTIVE", epfApplicable: true, socsoApplicable: true, eisApplicable: true, taxable: true, isAdditionalRemuneration: true },
    { code: "COMMISSION", name: "Sales Commission", type: "EARNING", category: "COMMISSION", epfApplicable: true, socsoApplicable: true, eisApplicable: true, taxable: true },
    { code: "MED_CLAIM", name: "Medical Reimbursement", type: "EARNING", category: "VARIABLE_ALLOWANCE", epfApplicable: false, socsoApplicable: false, eisApplicable: false, taxable: false },
    { code: "LOAN", name: "Staff Loan Repayment", type: "DEDUCTION", category: "OTHER_DEDUCTION", epfApplicable: false, socsoApplicable: false, eisApplicable: false, taxable: false },
    { code: "ADVANCE", name: "Salary Advance Recovery", type: "DEDUCTION", category: "OTHER_DEDUCTION", epfApplicable: false, socsoApplicable: false, eisApplicable: false, taxable: false },
  ];
  for (const c of components) await db.salaryComponent.upsert({ where: { code: c.code }, create: c, update: {} });

  // Shifts & schedules. Definitions are only created here; afterwards they are maintained in
  // Settings → Attendance (attendance.configure), so re-running never overwrites local changes.
  const shifts = [
    { code: "OFFICE", name: "Office Hours", startTime: "09:00", endTime: "18:00", breakMinutes: 60, graceMinutes: 10, halfDayMinutes: 300 },
    { code: "EARLY", name: "Early Shift", startTime: "08:00", endTime: "17:00", breakMinutes: 60, graceMinutes: 10, halfDayMinutes: 300 },
    { code: "SAT_HALF", name: "Saturday Half Day", startTime: "09:00", endTime: "13:00", breakMinutes: 0, graceMinutes: 10, halfDayMinutes: 120 },
    // Factory shifts
    { code: "DAY", name: "Day Shift", startTime: "08:00", endTime: "17:00", breakMinutes: 60, graceMinutes: 10, halfDayMinutes: 240 },
    { code: "EVENING", name: "Evening Shift", startTime: "16:00", endTime: "00:00", breakMinutes: 45, graceMinutes: 10, halfDayMinutes: 210 },
    { code: "NIGHT", name: "Night Shift", startTime: "00:00", endTime: "08:00", breakMinutes: 45, graceMinutes: 10, halfDayMinutes: 210 },
    { code: "SAT_FACTORY", name: "Saturday Half Day (Factory)", startTime: "08:00", endTime: "12:00", breakMinutes: 0, graceMinutes: 10, halfDayMinutes: 120 },
  ];
  for (const s of shifts) await db.shift.upsert({ where: { code: s.code }, create: s, update: {} });
  const sh = new Map((await db.shift.findMany()).map((s) => [s.code, s.id]));
  const S = (code: string) => sh.get(code)!;
  const weekdays = (id: string, sat: string | null = null) => [id, id, id, id, id, sat, null];
  const schedules = [
    { code: "STD", name: "Standard Office (Mon–Fri)", isDefault: true, description: "Corporate departments. 09:00–18:00, lunch 13:00–14:00. Rest days: Saturday, Sunday.", days: weekdays(S("OFFICE")) },
    { code: "OPS", name: "Operations (Mon–Fri + Sat half day)", isDefault: false, description: "Factory support (QC, maintenance, engineering, HSE, logistics). 08:00–17:00, lunch 12:00–13:00; Saturday 09:00–13:00. Rest day: Sunday.", days: weekdays(S("EARLY"), S("SAT_HALF")) },
    { code: "PROD_DAY", name: "Production — Fixed Day Shift", isDefault: false, description: "Production Line 1. Day shift 08:00–17:00; lunch 12:00–13:00 (unpaid, deducted) plus paid 10-min tea breaks at 10:00 and 15:00; Saturday 08:00–12:00. Rest day: Sunday.", days: weekdays(S("DAY"), S("SAT_FACTORY")) },
    { code: "PROD_ROT", name: "Production — 3-Shift Weekly Rotation", isDefault: false, description: "Production Lines 2–4. Rotates weekly Day (08:00–17:00) → Evening (16:00–00:00) → Night (00:00–08:00) through per-day shift assignments; base pattern is Day shift Mon–Fri. Unpaid break deducted: Day 60 min, Evening and Night 45 min (meal break at mid-shift). Rest days: Saturday, Sunday. Shift allowance applies.", days: weekdays(S("DAY")) },
    { code: "WH_ROT", name: "Warehouse — 2-Shift Weekly Rotation", isDefault: false, description: "Warehouse floor teams. Alternates weekly Day (08:00–17:00) ↔ Evening (16:00–00:00) through per-day shift assignments; base pattern is Day shift Mon–Fri. Rest days: Saturday, Sunday. Shift allowance applies.", days: weekdays(S("DAY")) },
  ];
  for (const s of schedules) {
    const ws = await db.workSchedule.upsert({ where: { code: s.code }, create: { code: s.code, name: s.name, isDefault: s.isDefault, description: s.description }, update: {} });
    if ((await db.workScheduleDay.count({ where: { scheduleId: ws.id } })) === 0) {
      await db.workScheduleDay.createMany({ data: s.days.map((shiftId, i) => ({ scheduleId: ws.id, dayOfWeek: i + 1, shiftId })) });
    }
  }

  // Leave types & policies (aligned with Employment Act 1955 minimums; configurable)
  const leaveTypes = [
    { code: "AL", name: "Annual Leave", color: "#2563EB", sortOrder: 1, policies: [{ name: "Below 2 years", min: 0, max: 24, days: 8, cf: 5 }, { name: "2 to 5 years", min: 24, max: 60, days: 12, cf: 5 }, { name: "5 years and above", min: 60, max: null, days: 16, cf: 5 }] },
    { code: "ML", name: "Medical Leave", color: "#16A34A", sortOrder: 2, requiresAttachment: true, minNoticeDays: 0, policies: [{ name: "Below 2 years", min: 0, max: 24, days: 14, cf: 0 }, { name: "2 to 5 years", min: 24, max: 60, days: 18, cf: 0 }, { name: "5 years and above", min: 60, max: null, days: 22, cf: 0 }], prorate: false },
    { code: "HL", name: "Hospitalisation Leave", color: "#0D9488", sortOrder: 3, requiresAttachment: true, allowHalfDay: false, countWeekends: true, policies: [{ name: "All staff", min: 0, max: null, days: 60, cf: 0 }], prorate: false },
    { code: "EL", name: "Emergency Leave", color: "#D97706", sortOrder: 4, policies: [{ name: "All staff", min: 0, max: null, days: 3, cf: 0 }], prorate: false },
    { code: "CL", name: "Compassionate Leave", color: "#7C3AED", sortOrder: 5, allowHalfDay: false, policies: [{ name: "All staff", min: 0, max: null, days: 3, cf: 0 }], prorate: false, flow: "HR_ONLY" as const },
    { code: "MAT", name: "Maternity Leave", color: "#DB2777", sortOrder: 6, allowHalfDay: false, countWeekends: true, countHolidays: true, gender: "FEMALE" as const, policies: [{ name: "Statutory", min: 0, max: null, days: 98, cf: 0 }], prorate: false, flow: "HR_ONLY" as const, maxConsecutive: 98 },
    { code: "PAT", name: "Paternity Leave", color: "#0891B2", sortOrder: 7, allowHalfDay: false, gender: "MALE" as const, policies: [{ name: "Statutory (12+ months service)", min: 12, max: null, days: 7, cf: 0 }], prorate: false, flow: "HR_ONLY" as const, maxConsecutive: 7 },
    { code: "UL", name: "Unpaid Leave", color: "#64748B", sortOrder: 8, isPaid: false, hasBalance: false, policies: [], prorate: false },
  ];
  for (const t of leaveTypes) {
    const lt = await db.leaveType.upsert({
      where: { code: t.code },
      create: {
        code: t.code,
        name: t.name,
        color: t.color,
        sortOrder: t.sortOrder,
        isPaid: t.isPaid ?? true,
        hasBalance: t.hasBalance ?? true,
        requiresAttachment: t.requiresAttachment ?? false,
        allowHalfDay: t.allowHalfDay ?? true,
        countWeekends: t.countWeekends ?? false,
        countHolidays: t.countHolidays ?? false,
        genderRestriction: t.gender ?? null,
        approvalFlow: t.flow ?? "MANAGER_THEN_HR",
        maxConsecutiveDays: t.maxConsecutive ?? null,
        minNoticeDays: t.code === "AL" ? 3 : 0,
      },
      update: {},
    });
    if ((await db.leavePolicy.count({ where: { leaveTypeId: lt.id } })) === 0) {
      for (const p of t.policies) {
        await db.leavePolicy.create({ data: { leaveTypeId: lt.id, name: p.name, minServiceMonths: p.min, maxServiceMonths: p.max, entitlementDays: p.days.toFixed(1), carryForwardMaxDays: p.cf.toFixed(1), prorateFirstYear: t.prorate ?? true, employmentTypes: [] } });
      }
    }
  }

  // Training categories
  for (const name of ["Compliance", "Leadership", "Technical", "Soft Skills", "Health & Safety", "Quality & Productivity"]) {
    await db.trainingCategory.upsert({ where: { name }, create: { name }, update: {} });
  }
}

/** Malaysian federal public holidays. Lunar-calendar dates are indicative and must be confirmed against the official gazette. */
export const HOLIDAYS: { date: string; name: string; indicative?: boolean }[] = [
  { date: "2026-01-01", name: "New Year's Day" },
  { date: "2026-02-17", name: "Chinese New Year", indicative: true },
  { date: "2026-02-18", name: "Chinese New Year (Day 2)", indicative: true },
  { date: "2026-03-21", name: "Hari Raya Aidilfitri", indicative: true },
  { date: "2026-03-22", name: "Hari Raya Aidilfitri (Day 2)", indicative: true },
  { date: "2026-05-01", name: "Labour Day" },
  { date: "2026-05-27", name: "Hari Raya Haji", indicative: true },
  { date: "2026-05-31", name: "Wesak Day", indicative: true },
  { date: "2026-06-01", name: "Agong's Birthday", indicative: true },
  { date: "2026-06-17", name: "Awal Muharram", indicative: true },
  { date: "2026-08-25", name: "Maulidur Rasul", indicative: true },
  { date: "2026-08-31", name: "National Day" },
  { date: "2026-09-16", name: "Malaysia Day" },
  { date: "2026-11-09", name: "Deepavali (observed)", indicative: true },
  { date: "2026-12-25", name: "Christmas Day" },
  { date: "2027-01-01", name: "New Year's Day" },
  { date: "2027-02-06", name: "Chinese New Year", indicative: true },
  { date: "2027-02-08", name: "Chinese New Year (observed)", indicative: true },
  { date: "2027-03-10", name: "Hari Raya Aidilfitri", indicative: true },
  { date: "2027-03-11", name: "Hari Raya Aidilfitri (Day 2)", indicative: true },
  { date: "2027-05-01", name: "Labour Day" },
  { date: "2027-05-17", name: "Hari Raya Haji", indicative: true },
  { date: "2027-05-20", name: "Wesak Day", indicative: true },
  { date: "2027-06-07", name: "Agong's Birthday", indicative: true },
  { date: "2027-08-31", name: "National Day" },
  { date: "2027-09-16", name: "Malaysia Day" },
  { date: "2027-12-25", name: "Christmas Day" },
];

export async function seedHolidays() {
  for (const h of HOLIDAYS) {
    await db.holiday.upsert({
      where: { date_name: { date: toDbDate(h.date), name: h.name } },
      create: { date: toDbDate(h.date), name: h.name, type: "PUBLIC", description: h.indicative ? "Indicative date — confirm against the official federal gazette" : null },
      update: {},
    });
  }
}
