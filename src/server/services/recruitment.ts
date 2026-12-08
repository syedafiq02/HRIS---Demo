import type { z } from "zod";
import { db } from "@/lib/db";
import { DomainError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { fromDbDate, todayISO, toDbDate } from "@/lib/time";
import type { ApplicationStage, Prisma } from "@/generated/prisma/client";
import type { candidateSchema, feedbackSchema, hireSchema, interviewSchema, offerSchema, stageChangeSchema, vacancySchema } from "@/lib/validation/recruitment";
import { audit } from "../audit";
import { assertCan, can, type AuthContext } from "../auth/context";
import { notify } from "../notify";
import { createEmployee } from "./employees";

/** Allowed pipeline moves: Applied → Screening → Shortlisted → Interview → Offered → Hired, or Rejected/Withdrawn. */
const TRANSITIONS: Record<ApplicationStage, ApplicationStage[]> = {
  APPLIED: ["SCREENING", "REJECTED", "WITHDRAWN"],
  SCREENING: ["SHORTLISTED", "REJECTED", "WITHDRAWN"],
  SHORTLISTED: ["INTERVIEW", "REJECTED", "WITHDRAWN"],
  INTERVIEW: ["OFFERED", "REJECTED", "WITHDRAWN"],
  OFFERED: ["HIRED", "REJECTED", "WITHDRAWN"],
  HIRED: [],
  REJECTED: ["SCREENING"],
  WITHDRAWN: [],
};

export function canTransition(from: ApplicationStage, to: ApplicationStage) {
  return TRANSITIONS[from].includes(to);
}

export async function nextVacancyCode() {
  const year = new Date().getFullYear();
  const count = await db.jobVacancy.count({ where: { code: { startsWith: `JV-${year}-` } } });
  return `JV-${year}-${String(count + 1).padStart(3, "0")}`;
}

export async function saveVacancy(ctx: AuthContext, input: z.infer<typeof vacancySchema>) {
  assertCan(ctx, "recruitment.manage");
  const { id, ...rest } = input;
  const data = {
    ...rest,
    salaryMin: rest.salaryMin != null ? rest.salaryMin.toFixed(2) : null,
    salaryMax: rest.salaryMax != null ? rest.salaryMax.toFixed(2) : null,
    closingDate: rest.closingDate ? toDbDate(rest.closingDate) : null,
  };
  const existing = id ? await db.jobVacancy.findUniqueOrThrow({ where: { id } }) : null;
  const postedAt = rest.status === "OPEN" && !existing?.postedAt ? new Date() : existing?.postedAt ?? null;
  const v = id
    ? await db.jobVacancy.update({ where: { id }, data: { ...data, postedAt } })
    : await db.jobVacancy.create({ data: { ...data, postedAt, code: await nextVacancyCode(), createdById: ctx.userId } });
  await audit(db, ctx, { category: "WORKFLOW", action: id ? "VACANCY_UPDATED" : "VACANCY_CREATED", entityType: "JobVacancy", entityId: v.id, summary: `${id ? "Updated" : "Created"} vacancy ${v.code} ${v.title} (${v.status})` });
  return v;
}

export async function listVacancies(f: { status?: string; q?: string }) {
  return db.jobVacancy.findMany({
    where: { ...(f.status ? { status: f.status as Prisma.JobVacancyWhereInput["status"] } : {}), ...(f.q ? { title: { contains: f.q, mode: "insensitive" } } : {}) },
    orderBy: { createdAt: "desc" },
    include: {
      department: { select: { name: true } },
      hiringManager: { select: { firstName: true, lastName: true } },
      _count: { select: { applications: true } },
      applications: { select: { stage: true } },
    },
  });
}

export async function saveCandidate(ctx: AuthContext, input: z.infer<typeof candidateSchema>, resumeFileId: string | null) {
  assertCan(ctx, "recruitment.manage");
  const { id, vacancyId, ...rest } = input;
  const data = { ...rest, expectedSalary: rest.expectedSalary != null ? rest.expectedSalary.toFixed(2) : null, yearsExperience: rest.yearsExperience ?? null };
  return db.$transaction(async (tx) => {
    const c = id
      ? await tx.candidate.update({ where: { id }, data: { ...data, ...(resumeFileId ? { resumeFileId } : {}) } })
      : await tx.candidate.create({ data: { ...data, resumeFileId } });
    if (vacancyId) {
      const vacancy = await tx.jobVacancy.findUniqueOrThrow({ where: { id: vacancyId } });
      if (vacancy.status !== "OPEN") throw new DomainError("Candidates can only apply to open vacancies.");
      const app = await tx.application.create({ data: { vacancyId, candidateId: c.id } });
      await tx.applicationEvent.create({ data: { applicationId: app.id, toStage: "APPLIED", actorId: ctx.userId, note: `Source: ${input.source ?? "—"}` } });
    }
    await audit(tx, ctx, { category: "DATA", action: id ? "CANDIDATE_UPDATED" : "CANDIDATE_CREATED", entityType: "Candidate", entityId: c.id, summary: `${id ? "Updated" : "Added"} candidate ${c.firstName} ${c.lastName}` });
    return c;
  });
}

export async function applyToVacancy(ctx: AuthContext, candidateId: string, vacancyId: string) {
  assertCan(ctx, "recruitment.manage");
  const vacancy = await db.jobVacancy.findUniqueOrThrow({ where: { id: vacancyId } });
  if (vacancy.status !== "OPEN") throw new DomainError("Candidates can only apply to open vacancies.");
  const app = await db.application.create({ data: { vacancyId, candidateId } });
  await db.applicationEvent.create({ data: { applicationId: app.id, toStage: "APPLIED", actorId: ctx.userId } });
  await audit(db, ctx, { category: "WORKFLOW", action: "APPLICATION_CREATED", entityType: "Application", entityId: app.id, summary: `Candidate applied to ${vacancy.code}` });
  return app;
}

export async function moveStage(ctx: AuthContext, input: z.infer<typeof stageChangeSchema>) {
  assertCan(ctx, "recruitment.manage");
  if (input.stage === "HIRED") throw new DomainError("Use “Convert to employee” to hire a candidate.");
  return db.$transaction(async (tx) => {
    const app = await tx.application.findUnique({ where: { id: input.applicationId } });
    if (!app) throw new NotFoundError("Application");
    if (!canTransition(app.stage, input.stage)) throw new DomainError(`Cannot move from ${app.stage} to ${input.stage}.`);
    if (input.stage === "REJECTED" && !input.note) throw new DomainError("Please record a rejection reason.");
    await tx.application.update({
      where: { id: app.id },
      data: { stage: input.stage, rating: input.rating ?? app.rating, rejectionReason: input.stage === "REJECTED" ? input.note : app.rejectionReason },
    });
    await tx.applicationEvent.create({ data: { applicationId: app.id, fromStage: app.stage, toStage: input.stage, note: input.note, actorId: ctx.userId } });
    await audit(tx, ctx, { category: "WORKFLOW", action: "APPLICATION_STAGE_CHANGED", entityType: "Application", entityId: app.id, summary: `${app.stage} → ${input.stage}${input.note ? `: ${input.note}` : ""}`, raw: true });
  });
}

export async function getApplication(ctx: AuthContext, id: string) {
  if (!can(ctx, "recruitment.view")) {
    // Panel interviewers may see applications they interview for.
    const onPanel = await db.interviewInterviewer.findFirst({ where: { userId: ctx.userId, interview: { applicationId: id } } });
    if (!onPanel) throw new ForbiddenError();
  }
  const app = await db.application.findUnique({
    where: { id },
    include: {
      candidate: { include: { resume: { select: { id: true, originalName: true } } } },
      vacancy: { include: { department: { select: { id: true, name: true } }, position: { select: { id: true, title: true } } } },
      events: { orderBy: { createdAt: "asc" } },
      interviews: { orderBy: { scheduledAt: "asc" }, include: { interviewers: { include: { user: { select: { id: true, name: true } } } }, feedback: { include: { interviewer: { select: { name: true } } } } } },
      offers: { orderBy: { createdAt: "desc" } },
      hiredEmployee: { select: { id: true, employeeNo: true } },
    },
  });
  if (!app) throw new NotFoundError("Application");
  return app;
}

export async function scheduleInterview(ctx: AuthContext, input: z.infer<typeof interviewSchema>) {
  assertCan(ctx, "recruitment.manage");
  const when = new Date(input.scheduledAt);
  if (Number.isNaN(when.getTime())) throw new DomainError("Invalid interview date/time.");
  return db.$transaction(async (tx) => {
    const app = await tx.application.findUnique({ where: { id: input.applicationId }, include: { candidate: true, vacancy: true } });
    if (!app) throw new NotFoundError("Application");
    if (!["SHORTLISTED", "INTERVIEW"].includes(app.stage)) throw new DomainError("Only shortlisted candidates can be scheduled for interview.");
    const users = await tx.user.findMany({ where: { id: { in: input.interviewerIds }, isActive: true }, select: { id: true } });
    if (users.length !== input.interviewerIds.length) throw new DomainError("One or more interviewers are invalid.");
    const iv = await tx.interview.create({
      data: {
        applicationId: app.id,
        round: input.round,
        scheduledAt: when,
        durationMinutes: input.durationMinutes,
        mode: input.mode,
        location: input.location,
        notes: input.notes,
        createdById: ctx.userId,
        interviewers: { create: input.interviewerIds.map((userId) => ({ userId })) },
      },
    });
    if (app.stage === "SHORTLISTED") {
      await tx.application.update({ where: { id: app.id }, data: { stage: "INTERVIEW" } });
      await tx.applicationEvent.create({ data: { applicationId: app.id, fromStage: "SHORTLISTED", toStage: "INTERVIEW", note: `Round ${input.round} scheduled`, actorId: ctx.userId } });
    }
    await notify(tx, input.interviewerIds, {
      type: "INTERVIEW_SCHEDULED",
      title: "Interview scheduled",
      body: `${app.candidate.firstName} ${app.candidate.lastName} for ${app.vacancy.title} — ${when.toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur" })}`,
      link: `/recruitment/applications/${app.id}`,
    });
    await audit(tx, ctx, { category: "WORKFLOW", action: "INTERVIEW_SCHEDULED", entityType: "Interview", entityId: iv.id, summary: `Round ${input.round} interview for ${app.candidate.firstName} ${app.candidate.lastName}` });
    return iv;
  });
}

export async function updateInterviewStatus(ctx: AuthContext, id: string, status: "COMPLETED" | "CANCELLED" | "NO_SHOW") {
  assertCan(ctx, "recruitment.manage");
  await db.interview.update({ where: { id }, data: { status } });
  await audit(db, ctx, { category: "WORKFLOW", action: "INTERVIEW_STATUS", entityType: "Interview", entityId: id, summary: `Interview marked ${status}` });
}

export async function submitFeedback(ctx: AuthContext, input: z.infer<typeof feedbackSchema>) {
  const onPanel = await db.interviewInterviewer.findUnique({ where: { interviewId_userId: { interviewId: input.interviewId, userId: ctx.userId } } });
  if (!onPanel) throw new ForbiddenError("Only panel members can submit feedback for this interview.");
  const { interviewId, ...rest } = input;
  const fb = await db.interviewFeedback.upsert({
    where: { interviewId_interviewerId: { interviewId, interviewerId: ctx.userId } },
    create: { interviewId, interviewerId: ctx.userId, ...rest },
    update: rest,
  });
  await db.interview.updateMany({ where: { id: interviewId, status: "SCHEDULED" }, data: { status: "COMPLETED" } });
  await audit(db, ctx, { category: "WORKFLOW", action: "INTERVIEW_FEEDBACK", entityType: "Interview", entityId: interviewId, summary: `Feedback submitted: ${input.recommendation}, ${input.rating}/5` });
  return fb;
}

export async function myInterviews(ctx: AuthContext) {
  return db.interview.findMany({
    where: { interviewers: { some: { userId: ctx.userId } } },
    orderBy: { scheduledAt: "desc" },
    take: 50,
    include: { application: { include: { candidate: { select: { firstName: true, lastName: true } }, vacancy: { select: { title: true } } } }, feedback: { where: { interviewerId: ctx.userId }, select: { id: true } } },
  });
}

export async function createOffer(ctx: AuthContext, input: z.infer<typeof offerSchema>) {
  assertCan(ctx, "recruitment.manage");
  return db.$transaction(async (tx) => {
    const app = await tx.application.findUnique({ where: { id: input.applicationId } });
    if (!app) throw new NotFoundError("Application");
    if (!["INTERVIEW", "OFFERED"].includes(app.stage)) throw new DomainError("Offers can be made after the interview stage.");
    const offer = await tx.jobOffer.create({
      data: { applicationId: app.id, positionTitle: input.positionTitle, offeredSalary: input.offeredSalary.toFixed(2), startDate: toDbDate(input.startDate), expiryDate: toDbDate(input.expiryDate), notes: input.notes, status: "DRAFT", createdById: ctx.userId },
    });
    if (app.stage === "INTERVIEW") {
      await tx.application.update({ where: { id: app.id }, data: { stage: "OFFERED" } });
      await tx.applicationEvent.create({ data: { applicationId: app.id, fromStage: "INTERVIEW", toStage: "OFFERED", note: "Offer prepared", actorId: ctx.userId } });
    }
    await audit(tx, ctx, { category: "WORKFLOW", action: "OFFER_CREATED", entityType: "JobOffer", entityId: offer.id, summary: `Offer prepared for application ${app.id}` });
    return offer;
  });
}

export async function setOfferStatus(ctx: AuthContext, id: string, status: "SENT" | "ACCEPTED" | "DECLINED" | "WITHDRAWN" | "EXPIRED") {
  assertCan(ctx, "recruitment.manage");
  return db.$transaction(async (tx) => {
    const offer = await tx.jobOffer.findUniqueOrThrow({ where: { id }, include: { application: true } });
    const allowed: Record<string, string[]> = { DRAFT: ["SENT", "WITHDRAWN"], SENT: ["ACCEPTED", "DECLINED", "WITHDRAWN", "EXPIRED"] };
    if (!allowed[offer.status]?.includes(status)) throw new DomainError(`Cannot change an offer from ${offer.status} to ${status}.`);
    await tx.jobOffer.update({ where: { id }, data: { status, respondedAt: ["ACCEPTED", "DECLINED"].includes(status) ? new Date() : null } });
    if (status === "DECLINED") {
      await tx.application.update({ where: { id: offer.applicationId }, data: { stage: "REJECTED", rejectionReason: "Offer declined by candidate" } });
      await tx.applicationEvent.create({ data: { applicationId: offer.applicationId, fromStage: offer.application.stage, toStage: "REJECTED", note: "Offer declined", actorId: ctx.userId } });
    }
    await audit(tx, ctx, { category: "WORKFLOW", action: `OFFER_${status}`, entityType: "JobOffer", entityId: id, summary: `Offer marked ${status}` });
  });
}

/** Convert a hired candidate to an employee without retyping candidate data. */
export async function hireCandidate(ctx: AuthContext, input: z.infer<typeof hireSchema>) {
  assertCan(ctx, "recruitment.manage");
  assertCan(ctx, "employee.create");
  const app = await db.application.findUnique({ where: { id: input.applicationId }, include: { candidate: true, vacancy: true, offers: { where: { status: "ACCEPTED" }, orderBy: { createdAt: "desc" }, take: 1 } } });
  if (!app) throw new NotFoundError("Application");
  if (app.stage !== "OFFERED") throw new DomainError("Only candidates with an offer can be hired.");
  const offer = app.offers[0];
  if (!offer) throw new DomainError("The candidate must have an accepted offer.");
  const created = await createEmployee(ctx, {
    firstName: app.candidate.firstName,
    lastName: app.candidate.lastName,
    preferredName: null,
    gender: input.gender,
    dateOfBirth: input.dateOfBirth,
    nationality: input.citizenship === "NON_CITIZEN" ? "Foreign" : "Malaysian",
    citizenship: input.citizenship,
    maritalStatus: "SINGLE",
    icNumber: input.icNumber,
    passportNo: input.passportNo,
    workEmail: input.workEmail,
    personalEmail: app.candidate.email,
    phone: app.candidate.phone,
    addressLine1: null,
    addressLine2: null,
    city: null,
    state: null,
    postcode: null,
    departmentId: app.vacancy.departmentId,
    positionId: input.positionId ?? app.vacancy.positionId,
    managerId: input.managerId ?? app.vacancy.hiringManagerId,
    workScheduleId: null,
    employmentType: app.vacancy.employmentType,
    status: "PROBATION",
    joinDate: fromDbDate(offer.startDate),
    probationEndDate: null,
    contractEndDate: null,
    epfNumber: null,
    socsoNumber: null,
    taxNumber: null,
    taxResident: true,
    spouseWorking: true,
    childrenCount: 0,
    childReliefAmount: 0,
    disabledSelf: false,
    disabledSpouse: false,
    zakatMonthly: 0,
    epfEmployeeRateOverride: null,
    eisExempt: false,
    basicSalary: can(ctx, "salary.manage") ? Number(offer.offeredSalary) : null,
    createAccount: input.createAccount,
    accountRole: "EMPLOYEE",
  });
  await db.$transaction(async (tx) => {
    await tx.application.update({ where: { id: app.id }, data: { stage: "HIRED", hiredEmployeeId: created.id } });
    await tx.applicationEvent.create({ data: { applicationId: app.id, fromStage: "OFFERED", toStage: "HIRED", note: `Converted to employee ${created.employeeNo}`, actorId: ctx.userId } });
    const hired = await tx.application.count({ where: { vacancyId: app.vacancyId, stage: "HIRED" } });
    if (hired >= app.vacancy.openings) await tx.jobVacancy.update({ where: { id: app.vacancyId }, data: { status: "FILLED" } });
    if (app.candidate.resumeFileId) {
      await tx.fileMetadata.update({ where: { id: app.candidate.resumeFileId }, data: { ownerEmployeeId: created.id } });
    }
    await audit(tx, ctx, { category: "WORKFLOW", action: "CANDIDATE_HIRED", entityType: "Application", entityId: app.id, summary: `Hired ${app.candidate.firstName} ${app.candidate.lastName} as ${created.employeeNo}` });
  });
  return created;
}

export async function recruitmentStats() {
  const [byStage, open, hiredThisYear] = await Promise.all([
    db.application.groupBy({ by: ["stage"], _count: true }),
    db.jobVacancy.count({ where: { status: "OPEN" } }),
    db.application.count({ where: { stage: "HIRED", updatedAt: { gte: toDbDate(`${todayISO().slice(0, 4)}-01-01`) } } }),
  ]);
  return { byStage: Object.fromEntries(byStage.map((s) => [s.stage, s._count])) as Record<string, number>, openVacancies: open, hiredThisYear };
}
