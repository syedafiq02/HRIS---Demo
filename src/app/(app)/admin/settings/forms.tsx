"use client";

import { z } from "zod";
import { FormBuilder, type FieldSpec, type Option } from "@/components/app/form-builder";
import { FormDialog } from "@/components/app/form-dialog";
import { ConfirmAction } from "@/components/app/confirm-action";
import { leavePolicySchema, leaveTypeSchema } from "@/lib/validation/leave";
import { holidaySchema, scheduleSchema, shiftSchema } from "@/lib/validation/attendance";
import { updateCompanyAction, updateSettingAction } from "../actions";
import { saveLeavePolicyAction, saveLeaveTypeAction } from "../../leave/actions";
import { deleteHolidayAction, saveHolidayAction, saveScheduleAction, saveShiftAction } from "../../attendance/actions";

// ─────────────────────────── Company ───────────────────────────

const opt = (max: number) => z.string().trim().max(max).optional().nullable();
const companyForm = z.object({
  name: z.string().trim().min(2, "Enter the company name").max(120),
  legalName: opt(160),
  registrationNo: opt(40),
  tagline: opt(160),
  email: z.string().trim().email("Enter a valid email").max(120).optional().nullable().or(z.literal("")),
  phone: opt(40),
  website: opt(160),
  addressLine1: opt(160),
  addressLine2: opt(160),
  city: opt(80),
  state: opt(80),
  postcode: opt(10),
  timezone: z.string().trim().min(3).max(60),
  currency: z.string().trim().length(3, "Use a 3-letter ISO code"),
  locale: z.string().trim().min(2).max(10),
  dateFormat: z.enum(["dd MMM yyyy", "dd/MM/yyyy", "yyyy-MM-dd", "MMM d, yyyy"]),
  epfEmployerNo: opt(40),
  socsoEmployerNo: opt(40),
  taxEmployerNo: opt(40),
});
export type CompanyValues = z.input<typeof companyForm>;

const TIMEZONES = ["Asia/Kuala_Lumpur", "Asia/Singapore", "Asia/Jakarta", "Asia/Bangkok", "UTC"].map((v) => ({ value: v, label: v }));
const LOCALES = [
  { value: "en-MY", label: "English (Malaysia)" },
  { value: "en-GB", label: "English (UK)" },
  { value: "ms-MY", label: "Bahasa Melayu (formats only)" },
];
const DATE_FORMATS = ["dd MMM yyyy", "dd/MM/yyyy", "yyyy-MM-dd", "MMM d, yyyy"].map((v) => ({ value: v, label: v }));

export function CompanyForm({ values }: { values: CompanyValues }) {
  return (
    <FormBuilder
      schema={companyForm}
      action={updateCompanyAction}
      defaultValues={values}
      submitLabel="Save company profile"
      fields={[
        { name: "h1", label: "Identity", type: "heading" },
        { name: "name", label: "Display name", required: true },
        { name: "legalName", label: "Legal name" },
        { name: "registrationNo", label: "SSM registration no." },
        { name: "tagline", label: "Tagline" },
        { name: "h2", label: "Contact", type: "heading" },
        { name: "email", label: "Email", type: "email" },
        { name: "phone", label: "Phone" },
        { name: "website", label: "Website" },
        { name: "addressLine1", label: "Address line 1" },
        { name: "addressLine2", label: "Address line 2" },
        { name: "city", label: "City" },
        { name: "state", label: "State" },
        { name: "postcode", label: "Postcode" },
        { name: "h3", label: "Regional", type: "heading" },
        { name: "timezone", label: "Time zone", type: "select", options: TIMEZONES, description: "Attendance and payroll cut-offs use this zone." },
        { name: "currency", label: "Currency", description: "ISO 4217 code. Payroll rules are written for MYR." },
        { name: "locale", label: "Language and number format", type: "select", options: LOCALES },
        { name: "dateFormat", label: "Date format", type: "select", options: DATE_FORMATS },
        { name: "h4", label: "Statutory employer numbers", type: "heading" },
        { name: "epfEmployerNo", label: "EPF employer no." },
        { name: "socsoEmployerNo", label: "PERKESO employer code" },
        { name: "taxEmployerNo", label: "LHDN employer no. (E)" },
      ]}
    />
  );
}

// ─────────────────────────── System preferences ───────────────────────────

const FLOWS = [
  { value: "MANAGER_THEN_HR", label: "Manager, then HR" },
  { value: "MANAGER_ONLY", label: "Manager only" },
  { value: "HR_ONLY", label: "HR only" },
];

const PREFS = {
  payroll: {
    schema: z.object({
      dailyRateDivisor: z.coerce.number().min(20).max(31),
      normalHoursPerDay: z.coerce.number().min(1).max(12),
      deductAbsence: z.boolean(),
      requireDifferentApprover: z.boolean(),
      payDayOfMonth: z.coerce.number().int().min(1).max(31),
    }),
    fields: [
      { name: "dailyRateDivisor", label: "Daily rate divisor", type: "number", description: "Monthly salary ÷ this = daily rate (Employment Act default 26)." },
      { name: "normalHoursPerDay", label: "Normal hours per day", type: "number", step: "0.5" },
      { name: "payDayOfMonth", label: "Default pay day", type: "number", step: "1" },
      { name: "deductAbsence", label: "Deduct unpaid absence from pay", type: "checkbox", span: 2 },
      { name: "requireDifferentApprover", label: "Approver must differ from preparer (maker-checker)", type: "checkbox", span: 2 },
    ],
  },
  attendance: {
    schema: z.object({
      minOvertimeMinutes: z.coerce.number().int().min(0).max(240),
      breakDeductAfterMinutes: z.coerce.number().int().min(0).max(720),
      allowRemoteClockIn: z.boolean(),
      overtimeFlow: z.enum(["MANAGER_THEN_HR", "MANAGER_ONLY", "HR_ONLY"]),
    }),
    fields: [
      { name: "minOvertimeMinutes", label: "Minimum overtime claim (minutes)", type: "number", step: "1" },
      { name: "breakDeductAfterMinutes", label: "Deduct break after (minutes worked)", type: "number", step: "1" },
      { name: "overtimeFlow", label: "Overtime approval", type: "select", options: FLOWS },
      { name: "allowRemoteClockIn", label: "Allow remote clock-in", type: "checkbox", span: 2 },
    ],
  },
  leave: {
    schema: z.object({
      allowBackdatedDays: z.coerce.number().int().min(0).max(60),
      autoAllocateOnNewYear: z.boolean(),
    }),
    fields: [
      { name: "allowBackdatedDays", label: "Allow backdated applications (days)", type: "number", step: "1" },
      { name: "autoAllocateOnNewYear", label: "Allocate entitlements automatically each new year", type: "checkbox", span: 2 },
    ],
  },
  notifications: {
    schema: z.object({
      emailEnabled: z.boolean(),
      reminderDaysBeforeReviewDue: z.coerce.number().int().min(0).max(30),
    }),
    fields: [
      { name: "reminderDaysBeforeReviewDue", label: "Review reminder (days before due)", type: "number", step: "1" },
      { name: "emailEnabled", label: "Send email copies of notifications", type: "checkbox", span: 2, description: "Stored for a future email integration. No email is sent by this version; in-app notifications are always on." },
    ],
  },
} satisfies Record<string, { schema: z.ZodType; fields: FieldSpec[] }>;

export type PrefKey = keyof typeof PREFS;

export function PreferenceForm({ settingKey, values }: { settingKey: PrefKey; values: Record<string, unknown> }) {
  const p = PREFS[settingKey];
  return <FormBuilder schema={p.schema} action={(v) => updateSettingAction({ key: settingKey, value: v as Record<string, unknown> })} defaultValues={values} fields={p.fields} submitLabel="Save" />;
}

// ─────────────────────────── Leave types & policies ───────────────────────────

export type LeaveTypeData = z.input<typeof leaveTypeSchema> & { id: string };

export function LeaveTypeDialog({ item }: { item?: LeaveTypeData }) {
  return (
    <FormDialog
      title={item ? `Edit ${item.name}` : "New leave type"}
      triggerLabel={item ? "Edit" : "New leave type"}
      triggerVariant={item ? "ghost" : "default"}
      triggerSize={item ? "xs" : "default"}
      schema={leaveTypeSchema}
      action={saveLeaveTypeAction}
      hidden={item ? { id: item.id } : undefined}
      wide
      defaultValues={
        item ?? {
          code: "", name: "", description: "", color: "#2563EB", isPaid: true, requiresAttachment: false, allowHalfDay: true, countWeekends: false, countHolidays: false,
          genderRestriction: null, minNoticeDays: 0, maxConsecutiveDays: null, allowNegative: false, hasBalance: true, approvalFlow: "MANAGER_THEN_HR", isActive: true,
        }
      }
      fields={[
        { name: "name", label: "Name", required: true },
        { name: "code", label: "Code", required: true, placeholder: "e.g. AL" },
        { name: "color", label: "Calendar colour", placeholder: "#2563EB" },
        { name: "approvalFlow", label: "Approval", type: "select", options: FLOWS },
        { name: "minNoticeDays", label: "Minimum notice (days)", type: "number", step: "1" },
        { name: "maxConsecutiveDays", label: "Maximum consecutive days", type: "number", step: "1" },
        { name: "genderRestriction", label: "Restricted to", type: "select", allowEmpty: true, options: [{ value: "FEMALE", label: "Female" }, { value: "MALE", label: "Male" }] },
        { name: "description", label: "Description", type: "textarea" },
        { name: "isPaid", label: "Paid leave", type: "checkbox" },
        { name: "hasBalance", label: "Tracks a balance", type: "checkbox" },
        { name: "allowHalfDay", label: "Allow half days", type: "checkbox" },
        { name: "requiresAttachment", label: "Requires a supporting document", type: "checkbox" },
        { name: "countWeekends", label: "Count rest days", type: "checkbox" },
        { name: "countHolidays", label: "Count public holidays", type: "checkbox" },
        { name: "allowNegative", label: "Allow negative balance", type: "checkbox" },
        { name: "isActive", label: "Active", type: "checkbox" },
      ]}
    />
  );
}

const EMPLOYMENT_TYPES = ["PERMANENT", "CONTRACT", "TEMPORARY", "PART_TIME", "INTERN"].map((v) => ({ value: v, label: v[0] + v.slice(1).toLowerCase().replace("_", "-") }));
export type PolicyData = Omit<z.input<typeof leavePolicySchema>, "leaveTypeId"> & { id: string };

export function LeavePolicyDialog({ leaveTypeId, typeName, item }: { leaveTypeId: string; typeName: string; item?: PolicyData }) {
  return (
    <FormDialog
      title={item ? `Edit ${item.name}` : `New ${typeName} policy`}
      description="Entitlement by length of service. The first matching active policy applies."
      triggerLabel={item ? "Edit" : "Add policy"}
      triggerVariant={item ? "ghost" : "outline"}
      triggerSize="xs"
      schema={leavePolicySchema}
      action={saveLeavePolicyAction}
      hidden={{ leaveTypeId, ...(item ? { id: item.id } : {}) }}
      defaultValues={item ?? { name: "", minServiceMonths: 0, maxServiceMonths: null, entitlementDays: 0, carryForwardMaxDays: 0, prorateFirstYear: true, employmentTypes: ["PERMANENT", "CONTRACT"], isActive: true }}
      fields={[
        { name: "name", label: "Name", required: true, span: 2 },
        { name: "minServiceMonths", label: "From service (months)", type: "number", step: "1" },
        { name: "maxServiceMonths", label: "Below service (months)", type: "number", step: "1", description: "Leave empty for no upper limit." },
        { name: "entitlementDays", label: "Entitlement (days a year)", type: "number", step: "0.5" },
        { name: "carryForwardMaxDays", label: "Carry forward (max days)", type: "number", step: "0.5" },
        { name: "employmentTypes", label: "Employment types", type: "multiselect", options: EMPLOYMENT_TYPES, span: 2 },
        { name: "prorateFirstYear", label: "Pro-rate in the year of joining", type: "checkbox" },
        { name: "isActive", label: "Active", type: "checkbox" },
      ]}
    />
  );
}

// ─────────────────────────── Shifts, schedules & holidays ───────────────────────────

export type ShiftData = z.input<typeof shiftSchema> & { id: string };

export function ShiftDialog({ item }: { item?: ShiftData }) {
  return (
    <FormDialog
      title={item ? `Edit ${item.name}` : "New shift"}
      triggerLabel={item ? "Edit" : "New shift"}
      triggerVariant={item ? "ghost" : "outline"}
      triggerSize={item ? "xs" : "sm"}
      schema={shiftSchema}
      action={saveShiftAction}
      hidden={item ? { id: item.id } : undefined}
      defaultValues={item ?? { code: "", name: "", startTime: "09:00", endTime: "18:00", breakMinutes: 60, graceMinutes: 10, halfDayMinutes: 240, isActive: true }}
      fields={[
        { name: "name", label: "Name", required: true },
        { name: "code", label: "Code", required: true },
        { name: "startTime", label: "Start", type: "time" },
        { name: "endTime", label: "End", type: "time", description: "An end before the start is an overnight shift." },
        { name: "breakMinutes", label: "Break (minutes)", type: "number", step: "1" },
        { name: "graceMinutes", label: "Late grace (minutes)", type: "number", step: "1" },
        { name: "halfDayMinutes", label: "Half-day threshold (minutes)", type: "number", step: "1" },
        { name: "isActive", label: "Active", type: "checkbox" },
      ]}
    />
  );
}

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export type ScheduleData = { id: string; code: string; name: string; description: string | null; isDefault: boolean; days: { dayOfWeek: number; shiftId: string | null }[] };

export function ScheduleDialog({ shifts, item }: { shifts: Option[]; item?: ScheduleData }) {
  const days = DAYS.map((_, i) => ({ dayOfWeek: i + 1, shiftId: item?.days.find((d) => d.dayOfWeek === i + 1)?.shiftId ?? null }));
  return (
    <FormDialog
      title={item ? `Edit ${item.name}` : "New work schedule"}
      description="Pick a shift for each weekday. Leave a day empty for a rest day."
      triggerLabel={item ? "Edit" : "New schedule"}
      triggerVariant={item ? "ghost" : "outline"}
      triggerSize={item ? "xs" : "sm"}
      schema={scheduleSchema}
      action={saveScheduleAction}
      hidden={item ? { id: item.id } : undefined}
      defaultValues={{ code: item?.code ?? "", name: item?.name ?? "", description: item?.description ?? "", isDefault: item?.isDefault ?? false, days }}
      fields={[
        { name: "name", label: "Name", required: true },
        { name: "code", label: "Code", required: true },
        ...DAYS.map((d, i): FieldSpec => ({ name: `days.${i}.shiftId`, label: d, type: "select", options: shifts, allowEmpty: true, placeholder: "Rest day" })),
        { name: "description", label: "Description", type: "textarea" },
        { name: "isDefault", label: "Default for new employees", type: "checkbox", span: 2 },
      ]}
    />
  );
}

export function HolidayDialog({ item }: { item?: { id: string; date: string; name: string; type: "PUBLIC" | "COMPANY" } }) {
  return (
    <FormDialog
      title={item ? `Edit ${item.name}` : "New holiday"}
      triggerLabel={item ? "Edit" : "Add holiday"}
      triggerVariant={item ? "ghost" : "outline"}
      triggerSize={item ? "xs" : "sm"}
      schema={holidaySchema}
      action={saveHolidayAction}
      hidden={item ? { id: item.id } : undefined}
      defaultValues={item ?? { date: "", name: "", type: "PUBLIC" }}
      fields={[
        { name: "name", label: "Name", required: true, span: 2 },
        { name: "date", label: "Date", type: "date", required: true },
        { name: "type", label: "Type", type: "select", options: [{ value: "PUBLIC", label: "Public holiday" }, { value: "COMPANY", label: "Company holiday" }] },
      ]}
    />
  );
}

export function DeleteHoliday({ id, name }: { id: string; name: string }) {
  return <ConfirmAction label="Remove" size="xs" variant="ghost" title={`Remove ${name}?`} description="Attendance already processed for this date is not recalculated." confirmLabel="Remove" action={() => deleteHolidayAction(id)} />;
}
