import type { z } from "zod";
import { db } from "@/lib/db";
import { jsonStringArray } from "@/lib/json-array";
import { DomainError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { fromDbDate, todayISO, toDbDate } from "@/lib/time";
import type { Prisma } from "@/generated/prisma/client";
import type { assignSchema, certificateSchema, completeSchema, programmeSchema, sessionSchema } from "@/lib/validation/training";
import { audit } from "../audit";
import { assertCan, assertEmployeeLinked, can, type AuthContext } from "../auth/context";
import { managedEmployeeIds } from "../auth/scope";
import { notify } from "../notify";

const SEAT_TAKING = ["REGISTERED", "ATTENDED", "COMPLETED", "FAILED"] as const;

export async function nextProgrammeCode() {
  const year = new Date().getFullYear();
  const n = await db.trainingProgramme.count({ where: { code: { startsWith: `TRN-${year}-` } } });
  return `TRN-${year}-${String(n + 1).padStart(3, "0")}`;
}

export async function saveProgramme(ctx: AuthContext, input: z.infer<typeof programmeSchema>) {
  assertCan(ctx, "training.manage");
  const { id, skills, ...rest } = input;
  const data = {
    ...rest,
    startDate: toDbDate(rest.startDate),
    endDate: toDbDate(rest.endDate),
    durationHours: rest.durationHours.toFixed(1),
    cost: rest.cost.toFixed(2),
    skills: skills.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 15),
  };
  if (id) {
    const taken = await db.trainingEnrollment.count({ where: { programmeId: id, status: { in: [...SEAT_TAKING] } } });
    if (rest.capacity < taken) throw new DomainError(`Capacity cannot be below the ${taken} confirmed participant(s).`);
  }
  const p = id ? await db.trainingProgramme.update({ where: { id }, data }) : await db.trainingProgramme.create({ data: { ...data, code: await nextProgrammeCode() } });
  await audit(db, ctx, { category: "DATA", action: id ? "PROGRAMME_UPDATED" : "PROGRAMME_CREATED", entityType: "TrainingProgramme", entityId: p.id, summary: `${id ? "Updated" : "Created"} programme ${p.code} ${p.title}` });
  return p;
}

export async function addSession(ctx: AuthContext, input: z.infer<typeof sessionSchema>) {
  assertCan(ctx, "training.manage");
  const startsAt = new Date(input.startsAt);
  const endsAt = new Date(input.endsAt);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) throw new DomainError("Session end must be after start.");
  const s = await db.trainingSession.create({ data: { programmeId: input.programmeId, title: input.title, startsAt, endsAt, location: input.location } });
  await audit(db, ctx, { category: "DATA", action: "SESSION_ADDED", entityType: "TrainingProgramme", entityId: input.programmeId, summary: `Added session "${input.title}"` });
  return s;
}

async function seatsTaken(programmeId: string) {
  return db.trainingEnrollment.count({ where: { programmeId, status: { in: [...SEAT_TAKING] } } });
}

/** Self-registration. When full, the employee is waitlisted. */
export async function selfRegister(ctx: AuthContext, programmeId: string) {
  assertCan(ctx, "training.self");
  const employeeId = assertEmployeeLinked(ctx);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`UPDATE training_programmes SET id = id WHERE id = ${programmeId}`; // take the write lock first (like FOR UPDATE)
    const p = await tx.trainingProgramme.findUnique({ where: { id: programmeId } });
    if (!p) throw new NotFoundError("Programme");
    if (p.status !== "OPEN") throw new DomainError("Registration for this programme is not open.");
    if (fromDbDate(p.startDate) < todayISO()) throw new DomainError("This programme has already started.");
    const existing = await tx.trainingEnrollment.findUnique({ where: { programmeId_employeeId: { programmeId, employeeId } } });
    if (existing && existing.status !== "CANCELLED") throw new DomainError("You are already registered.");
    const taken = await tx.trainingEnrollment.count({ where: { programmeId, status: { in: [...SEAT_TAKING] } } });
    const status = taken >= p.capacity ? "WAITLISTED" : "REGISTERED";
    const e = existing
      ? await tx.trainingEnrollment.update({ where: { id: existing.id }, data: { status, enrolledAt: new Date(), assignedById: null } })
      : await tx.trainingEnrollment.create({ data: { programmeId, employeeId, status } });
    await audit(tx, ctx, { category: "WORKFLOW", action: "TRAINING_REGISTERED", entityType: "TrainingEnrollment", entityId: e.id, summary: `Registered for ${p.code} (${status})` });
    return e;
  });
}

export async function assignParticipants(ctx: AuthContext, input: z.infer<typeof assignSchema>) {
  const isHr = can(ctx, "training.manage");
  if (!isHr) {
    assertCan(ctx, "training.view.team");
    const team = ctx.employeeId ? await managedEmployeeIds(ctx.employeeId) : [];
    if (input.employeeIds.some((id) => !team.includes(id))) throw new ForbiddenError("You can only assign training to your team.");
  }
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`UPDATE training_programmes SET id = id WHERE id = ${input.programmeId}`; // take the write lock first (like FOR UPDATE)
    const p = await tx.trainingProgramme.findUniqueOrThrow({ where: { id: input.programmeId } });
    if (["COMPLETED", "CANCELLED"].includes(p.status)) throw new DomainError("This programme is closed.");
    let taken = await tx.trainingEnrollment.count({ where: { programmeId: p.id, status: { in: [...SEAT_TAKING] } } });
    let added = 0;
    for (const employeeId of input.employeeIds) {
      const existing = await tx.trainingEnrollment.findUnique({ where: { programmeId_employeeId: { programmeId: p.id, employeeId } } });
      if (existing && existing.status !== "CANCELLED") continue;
      const status = taken >= p.capacity ? "WAITLISTED" : "REGISTERED";
      if (status === "REGISTERED") taken++;
      if (existing) await tx.trainingEnrollment.update({ where: { id: existing.id }, data: { status, assignedById: ctx.userId, enrolledAt: new Date() } });
      else await tx.trainingEnrollment.create({ data: { programmeId: p.id, employeeId, status, assignedById: ctx.userId } });
      added++;
    }
    const users = await tx.user.findMany({ where: { employeeId: { in: input.employeeIds }, isActive: true }, select: { id: true } });
    await notify(tx, users.map((u) => u.id), { type: "TRAINING_ASSIGNED", title: "Training assigned", body: `You have been enrolled in ${p.title} (${fromDbDate(p.startDate)}).`, link: "/training" });
    await audit(tx, ctx, { category: "WORKFLOW", action: "TRAINING_ASSIGNED", entityType: "TrainingProgramme", entityId: p.id, summary: `Assigned ${added} participant(s) to ${p.code}` });
    return added;
  });
}

export async function cancelEnrollment(ctx: AuthContext, enrollmentId: string) {
  return db.$transaction(async (tx) => {
    const e = await tx.trainingEnrollment.findUnique({ where: { id: enrollmentId }, include: { programme: true } });
    if (!e) throw new NotFoundError("Enrolment");
    if (e.employeeId !== ctx.employeeId) assertCan(ctx, "training.manage");
    if (!["REGISTERED", "WAITLISTED"].includes(e.status)) throw new DomainError("Only registered or waitlisted enrolments can be cancelled.");
    await tx.trainingEnrollment.update({ where: { id: enrollmentId }, data: { status: "CANCELLED" } });
    // Promote the earliest waitlisted participant.
    if (e.status === "REGISTERED") {
      const next = await tx.trainingEnrollment.findFirst({ where: { programmeId: e.programmeId, status: "WAITLISTED" }, orderBy: { enrolledAt: "asc" } });
      if (next) {
        await tx.trainingEnrollment.update({ where: { id: next.id }, data: { status: "REGISTERED" } });
        const u = await tx.user.findFirst({ where: { employeeId: next.employeeId }, select: { id: true } });
        await notify(tx, [u?.id], { type: "TRAINING_ASSIGNED", title: "You're off the waitlist", body: `A seat opened up in ${e.programme.title}.`, link: "/training" });
      }
    }
    await audit(tx, ctx, { category: "WORKFLOW", action: "TRAINING_CANCELLED", entityType: "TrainingEnrollment", entityId: enrollmentId, summary: `Enrolment in ${e.programme.code} cancelled` });
  });
}

export async function markSessionAttendance(ctx: AuthContext, sessionId: string, enrollmentId: string, present: boolean) {
  assertCan(ctx, "training.manage");
  await db.trainingAttendance.upsert({ where: { sessionId_enrollmentId: { sessionId, enrollmentId } }, create: { sessionId, enrollmentId, present }, update: { present, markedAt: new Date() } });
  if (present) await db.trainingEnrollment.updateMany({ where: { id: enrollmentId, status: "REGISTERED" }, data: { status: "ATTENDED" } });
}

/** Record the outcome. Completion upgrades the employee's skills from the programme's skill tags. */
export async function completeEnrollment(ctx: AuthContext, input: z.infer<typeof completeSchema>) {
  assertCan(ctx, "training.manage");
  return db.$transaction(async (tx) => {
    const e = await tx.trainingEnrollment.findUnique({ where: { id: input.enrollmentId }, include: { programme: true } });
    if (!e) throw new NotFoundError("Enrolment");
    if (["CANCELLED", "WAITLISTED"].includes(e.status)) throw new DomainError("This participant is not confirmed.");
    await tx.trainingEnrollment.update({ where: { id: e.id }, data: { status: input.status, score: input.score ?? null, feedback: input.feedback, completedAt: input.status === "COMPLETED" ? new Date() : null } });
    if (input.status === "COMPLETED") {
      for (const skill of jsonStringArray(e.programme.skills)) {
        const cur = await tx.employeeSkill.findUnique({ where: { employeeId_skill: { employeeId: e.employeeId, skill } } });
        await tx.employeeSkill.upsert({
          where: { employeeId_skill: { employeeId: e.employeeId, skill } },
          create: { employeeId: e.employeeId, skill, level: 2, source: "TRAINING" },
          update: { level: Math.min(5, (cur?.level ?? 1) + 1), source: "TRAINING", lastAssessedAt: new Date() },
        });
      }
    }
    await audit(tx, ctx, { category: "WORKFLOW", action: "TRAINING_OUTCOME", entityType: "TrainingEnrollment", entityId: e.id, summary: `${e.programme.code}: ${input.status}${input.score != null ? ` (${input.score}%)` : ""}` });
  });
}

export async function addCertificate(ctx: AuthContext, input: z.infer<typeof certificateSchema>, fileId: string | null) {
  if (input.employeeId !== ctx.employeeId) assertCan(ctx, "training.manage");
  const c = await db.trainingCertificate.create({
    data: {
      employeeId: input.employeeId,
      enrollmentId: input.enrollmentId || null,
      title: input.title,
      issuer: input.issuer,
      issuedDate: toDbDate(input.issuedDate),
      expiryDate: input.expiryDate ? toDbDate(input.expiryDate) : null,
      credentialId: input.credentialId,
      fileId,
    },
  });
  await audit(db, ctx, { category: "DATA", action: "CERTIFICATE_ADDED", entityType: "TrainingCertificate", entityId: c.id, summary: `Certificate "${c.title}" recorded` });
  return c;
}

export async function listProgrammes(f: { status?: string; q?: string } = {}) {
  const rows = await db.trainingProgramme.findMany({
    where: { ...(f.status ? { status: f.status as Prisma.TrainingProgrammeWhereInput["status"] } : {}), ...(f.q ? { title: { contains: f.q } } : {}) },
    orderBy: { startDate: "desc" },
    include: { category: { select: { name: true } }, enrollments: { select: { status: true } } },
  });
  return rows.map((p) => ({ ...p, seatsTaken: p.enrollments.filter((e) => (SEAT_TAKING as readonly string[]).includes(e.status)).length, waitlisted: p.enrollments.filter((e) => e.status === "WAITLISTED").length }));
}

export async function getProgramme(ctx: AuthContext, id: string) {
  const p = await db.trainingProgramme.findUnique({
    where: { id },
    include: {
      category: true,
      sessions: { orderBy: { startsAt: "asc" }, include: { attendance: true } },
      enrollments: { orderBy: { enrolledAt: "asc" }, include: { employee: { select: { id: true, firstName: true, lastName: true, employeeNo: true, department: { select: { name: true } } } } } },
    },
  });
  if (!p) throw new NotFoundError("Programme");
  if (can(ctx, "training.manage")) return { programme: p, seatsTaken: await seatsTaken(id) };
  const team = ctx.employeeId && can(ctx, "training.view.team") ? await managedEmployeeIds(ctx.employeeId) : [];
  const visible = new Set([...team, ctx.employeeId]);
  return { programme: { ...p, enrollments: p.enrollments.filter((e) => visible.has(e.employeeId)) }, seatsTaken: await seatsTaken(id) };
}

export async function myTraining(ctx: AuthContext) {
  if (!ctx.employeeId) return { enrollments: [], certificates: [], skills: [] };
  const [enrollments, certificates, skills] = await Promise.all([
    db.trainingEnrollment.findMany({ where: { employeeId: ctx.employeeId }, orderBy: { enrolledAt: "desc" }, include: { programme: { include: { category: { select: { name: true } } } } } }),
    db.trainingCertificate.findMany({ where: { employeeId: ctx.employeeId }, orderBy: { issuedDate: "desc" } }),
    db.employeeSkill.findMany({ where: { employeeId: ctx.employeeId }, orderBy: { level: "desc" } }),
  ]);
  return { enrollments, certificates, skills };
}
