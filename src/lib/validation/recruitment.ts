import { z } from "zod";
import { isoDate, optionalIsoDate, optionalText, optionalUuid, uuid } from "./common";

export const VACANCY_STATUSES = ["DRAFT", "OPEN", "ON_HOLD", "CLOSED", "FILLED"] as const;
export const STAGES = ["APPLIED", "SCREENING", "SHORTLISTED", "INTERVIEW", "OFFERED", "HIRED", "REJECTED", "WITHDRAWN"] as const;

export const vacancySchema = z
  .object({
    id: z.string().uuid().optional(),
    title: z.string().trim().min(3).max(100),
    departmentId: uuid,
    positionId: optionalUuid,
    hiringManagerId: optionalUuid,
    employmentType: z.enum(["PERMANENT", "CONTRACT", "TEMPORARY", "PART_TIME", "INTERN"]),
    location: z.string().trim().min(2).max(80),
    description: z.string().trim().min(20, "Describe the role (min 20 characters)").max(5000),
    requirements: z.string().trim().min(10).max(5000),
    salaryMin: z.coerce.number().min(0).max(1_000_000).nullable().optional(),
    salaryMax: z.coerce.number().min(0).max(1_000_000).nullable().optional(),
    openings: z.coerce.number().int().min(1).max(100),
    closingDate: optionalIsoDate,
    status: z.enum(VACANCY_STATUSES),
  })
  .refine((v) => v.salaryMin == null || v.salaryMax == null || v.salaryMax >= v.salaryMin, { path: ["salaryMax"], message: "Maximum must be ≥ minimum" });

export const candidateSchema = z.object({
  id: z.string().uuid().optional(),
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  email: z.string().trim().toLowerCase().email().max(120),
  phone: optionalText(30),
  currentCompany: optionalText(100),
  currentTitle: optionalText(100),
  yearsExperience: z.coerce.number().int().min(0).max(60).nullable().optional(),
  expectedSalary: z.coerce.number().min(0).max(1_000_000).nullable().optional(),
  source: optionalText(60),
  notes: optionalText(2000),
  vacancyId: optionalUuid,
});

export const stageChangeSchema = z.object({
  applicationId: uuid,
  stage: z.enum(STAGES),
  note: optionalText(500),
  rating: z.coerce.number().int().min(1).max(5).nullable().optional(),
});

export const interviewSchema = z.object({
  applicationId: uuid,
  scheduledAt: z.string().min(10, "Pick a date and time"),
  durationMinutes: z.coerce.number().int().min(15).max(480),
  mode: z.enum(["ONSITE", "VIDEO", "PHONE"]),
  location: optionalText(200),
  round: z.coerce.number().int().min(1).max(10),
  interviewerIds: z.array(uuid).min(1, "Choose at least one interviewer"),
  notes: optionalText(1000),
});

export const feedbackSchema = z.object({
  interviewId: uuid,
  rating: z.coerce.number().int().min(1).max(5),
  recommendation: z.enum(["STRONG_HIRE", "HIRE", "NO_HIRE", "STRONG_NO_HIRE"]),
  strengths: optionalText(2000),
  concerns: optionalText(2000),
  comments: optionalText(2000),
});

export const offerSchema = z
  .object({
    applicationId: uuid,
    positionTitle: z.string().trim().min(2).max(100),
    offeredSalary: z.coerce.number().min(1).max(1_000_000),
    startDate: isoDate,
    expiryDate: isoDate,
    notes: optionalText(1000),
  })
  .refine((v) => v.expiryDate >= new Date().toISOString().slice(0, 10), { path: ["expiryDate"], message: "Expiry must be in the future" });

export const offerStatusSchema = z.object({ id: uuid, status: z.enum(["SENT", "ACCEPTED", "DECLINED", "WITHDRAWN", "EXPIRED"]) });

export const hireSchema = z.object({
  applicationId: uuid,
  gender: z.enum(["MALE", "FEMALE"]),
  dateOfBirth: isoDate,
  citizenship: z.enum(["CITIZEN", "PERMANENT_RESIDENT", "NON_CITIZEN"]),
  icNumber: optionalText(14),
  passportNo: optionalText(20),
  workEmail: z.string().trim().toLowerCase().email(),
  positionId: optionalUuid,
  managerId: optionalUuid,
  createAccount: z.boolean(),
});
