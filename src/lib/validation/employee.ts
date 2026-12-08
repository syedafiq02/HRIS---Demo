import { z } from "zod";
import { isoDate, optionalIsoDate, optionalText, optionalUuid, reason, uuid } from "./common";

const icRegex = /^\d{6}-?\d{2}-?\d{4}$/;
const phoneRegex = /^[+0-9][0-9\s-]{6,19}$/;

export const GENDERS = ["MALE", "FEMALE"] as const;
export const CITIZENSHIPS = ["CITIZEN", "PERMANENT_RESIDENT", "NON_CITIZEN"] as const;
export const MARITAL = ["SINGLE", "MARRIED", "DIVORCED", "WIDOWED"] as const;
export const EMPLOYMENT_TYPES = ["PERMANENT", "CONTRACT", "TEMPORARY", "PART_TIME", "INTERN"] as const;
export const EMPLOYMENT_STATUSES = ["ACTIVE", "PROBATION", "ON_LEAVE", "RESIGNED", "TERMINATED"] as const;

export const employeeBaseSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required").max(60),
  lastName: z.string().trim().min(1, "Last name is required").max(60),
  preferredName: optionalText(60),
  gender: z.enum(GENDERS),
  dateOfBirth: isoDate,
  nationality: z.string().trim().min(2).max(60),
  citizenship: z.enum(CITIZENSHIPS),
  maritalStatus: z.enum(MARITAL),
  icNumber: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || icRegex.test(v), "MyKad number must be 12 digits (e.g. 900101-14-5678)"),
  passportNo: optionalText(20),
  workEmail: z.string().trim().toLowerCase().email("Enter a valid email").max(120),
  personalEmail: z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .nullable()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || z.string().email().safeParse(v).success, "Enter a valid email"),
  phone: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || phoneRegex.test(v), "Enter a valid phone number"),
  addressLine1: optionalText(160),
  addressLine2: optionalText(160),
  city: optionalText(80),
  state: optionalText(80),
  postcode: optionalText(10),
  departmentId: optionalUuid,
  positionId: optionalUuid,
  managerId: optionalUuid,
  workScheduleId: optionalUuid,
  employmentType: z.enum(EMPLOYMENT_TYPES),
  joinDate: isoDate,
  probationEndDate: optionalIsoDate,
  contractEndDate: optionalIsoDate,
  // statutory & tax profile
  epfNumber: optionalText(20),
  socsoNumber: optionalText(20),
  taxNumber: optionalText(20),
  taxResident: z.boolean(),
  spouseWorking: z.boolean(),
  childrenCount: z.coerce.number().int().min(0).max(20),
  childReliefAmount: z.coerce.number().min(0).max(100000),
  disabledSelf: z.boolean(),
  disabledSpouse: z.boolean(),
  zakatMonthly: z.coerce.number().min(0).max(100000),
  epfEmployeeRateOverride: z
    .union([z.coerce.number().min(0).max(30), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v === "" || v === undefined || v === null ? null : v)),
  eisExempt: z.boolean(),
});

export const employeeCreateSchema = employeeBaseSchema
  .extend({
    status: z.enum(["ACTIVE", "PROBATION"]),
    basicSalary: z.coerce.number().min(0).max(1_000_000).optional().nullable(),
    createAccount: z.boolean(),
    accountRole: z.enum(["EMPLOYEE", "MANAGER", "HR_EXECUTIVE", "HR_ADMIN"]).default("EMPLOYEE"),
  })
  .superRefine((v, ctx) => {
    if (v.probationEndDate && v.probationEndDate < v.joinDate) ctx.addIssue({ code: "custom", path: ["probationEndDate"], message: "Must be after the join date" });
    if (v.contractEndDate && v.contractEndDate < v.joinDate) ctx.addIssue({ code: "custom", path: ["contractEndDate"], message: "Must be after the join date" });
    if ((v.employmentType === "CONTRACT" || v.employmentType === "TEMPORARY") && !v.contractEndDate) ctx.addIssue({ code: "custom", path: ["contractEndDate"], message: "Contract and temporary staff need a contract end date" });
    if (v.citizenship !== "NON_CITIZEN" && !v.icNumber) ctx.addIssue({ code: "custom", path: ["icNumber"], message: "MyKad / MyPR number is required" });
    if (v.citizenship === "NON_CITIZEN" && !v.passportNo) ctx.addIssue({ code: "custom", path: ["passportNo"], message: "Passport number is required for non-citizens" });
  });

export const employeeUpdateSchema = employeeBaseSchema.extend({ id: uuid });

export const selfProfileSchema = z.object({
  preferredName: optionalText(60),
  personalEmail: employeeBaseSchema.shape.personalEmail,
  phone: employeeBaseSchema.shape.phone,
  addressLine1: optionalText(160),
  addressLine2: optionalText(160),
  city: optionalText(80),
  state: optionalText(80),
  postcode: optionalText(10),
});

export const emergencyContactSchema = z.object({
  id: z.string().uuid().optional(),
  employeeId: uuid,
  name: z.string().trim().min(2).max(100),
  relationship: z.string().trim().min(2).max(40),
  phone: z.string().trim().regex(phoneRegex, "Enter a valid phone number"),
  altPhone: employeeBaseSchema.shape.phone,
  address: optionalText(300),
});

export const bankAccountSchema = z.object({
  employeeId: uuid,
  bankName: z.string().trim().min(2).max(80),
  accountNo: z.string().trim().regex(/^[0-9-]{6,20}$/, "Account number must be 6–20 digits"),
  accountHolder: z.string().trim().min(2).max(100),
});

export const CHANGE_TYPES = ["CONFIRMATION", "PROMOTION", "TRANSFER", "STATUS_CHANGE", "CONTRACT_RENEWAL", "OTHER"] as const;

export const employmentChangeSchema = z.object({
  employeeId: uuid,
  changeType: z.enum(CHANGE_TYPES),
  effectiveDate: isoDate,
  departmentId: optionalUuid,
  positionId: optionalUuid,
  managerId: optionalUuid,
  employmentType: z.enum(EMPLOYMENT_TYPES).optional().nullable(),
  status: z.enum(["ACTIVE", "PROBATION", "ON_LEAVE"]).optional().nullable(),
  contractEndDate: optionalIsoDate,
  remarks: z.string().trim().min(3, "Add remarks").max(500),
});

export const SEPARATION_TYPES = ["RESIGNATION", "TERMINATION", "CONTRACT_END", "RETIREMENT"] as const;

export const separationSchema = z
  .object({
    employeeId: uuid,
    type: z.enum(SEPARATION_TYPES),
    noticeDate: isoDate,
    lastWorkingDate: isoDate,
    reason,
  })
  .refine((v) => v.lastWorkingDate >= v.noticeDate, { path: ["lastWorkingDate"], message: "Last working day must be on/after the notice date" });

export const DOCUMENT_CATEGORIES = ["IDENTIFICATION", "CONTRACT", "OFFER_LETTER", "CERTIFICATE", "RESUME", "MEDICAL", "PAYROLL", "OTHER"] as const;

export type EmployeeCreateInput = z.infer<typeof employeeCreateSchema>;
export type EmployeeUpdateInput = z.infer<typeof employeeUpdateSchema>;
