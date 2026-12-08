"use server";

import { z } from "zod";
import { runAction } from "@/server/action";
import { uuid } from "@/lib/validation/common";
import { assignSchema, certificateSchema, completeSchema, programmeSchema, sessionSchema } from "@/lib/validation/training";
import { addCertificate, addSession, assignParticipants, cancelEnrollment, completeEnrollment, markSessionAttendance, saveProgramme, selfRegister } from "@/server/services/training";
import { fromFormFile, storeFile } from "@/server/services/files";

const idOnly = z.object({ id: uuid });
const asMyt = (v: string) => (/[zZ]|[+-]\d{2}:?\d{2}$/.test(v) ? v : /T\d{2}:\d{2}$/.test(v) ? `${v}:00+08:00` : `${v}+08:00`);

export async function saveProgrammeAction(raw: z.input<typeof programmeSchema>) {
  return runAction(programmeSchema, raw, (i, ctx) => saveProgramme(ctx, i).then((p) => p.id), { permission: "training.manage", message: "Programme saved" });
}
export async function addSessionAction(raw: z.input<typeof sessionSchema>) {
  const fixed = raw ? { ...raw, startsAt: raw.startsAt ? asMyt(raw.startsAt) : raw.startsAt, endsAt: raw.endsAt ? asMyt(raw.endsAt) : raw.endsAt } : raw;
  return runAction(sessionSchema, fixed, (i, ctx) => addSession(ctx, i).then((s) => s.id), { permission: "training.manage", message: "Session added" });
}
export async function registerAction(raw: { id: string }) {
  return runAction(idOnly, raw, (i, ctx) => selfRegister(ctx, i.id).then((e) => e.status), { permission: "training.self", message: "Registration recorded" });
}
export async function assignAction(raw: z.input<typeof assignSchema>) {
  return runAction(assignSchema, raw, (i, ctx) => assignParticipants(ctx, i), { permission: ["training.manage", "training.view.team"], message: "Participants assigned" });
}
export async function cancelEnrollmentAction(raw: { id: string }) {
  return runAction(idOnly, raw, (i, ctx) => cancelEnrollment(ctx, i.id), { message: "Enrolment cancelled" });
}
const attendanceSchema = z.object({ sessionId: uuid, enrollmentId: uuid, present: z.boolean() });
export async function attendanceAction(raw: z.input<typeof attendanceSchema>) {
  return runAction(attendanceSchema, raw, (i, ctx) => markSessionAttendance(ctx, i.sessionId, i.enrollmentId, i.present), { permission: "training.manage" });
}
export async function completeAction(raw: z.input<typeof completeSchema>) {
  return runAction(completeSchema, raw, (i, ctx) => completeEnrollment(ctx, i), { permission: "training.manage", message: "Outcome recorded" });
}
export async function certificateAction(raw: z.input<typeof certificateSchema> & { file?: unknown }) {
  const upload = raw?.file;
  return runAction(
    certificateSchema,
    raw,
    async (i, ctx) => {
      const f = await fromFormFile(upload);
      const stored = f ? await storeFile(f, { purpose: "TRAINING_CERTIFICATE", ownerEmployeeId: i.employeeId, uploadedById: ctx.userId }) : null;
      return addCertificate(ctx, i, stored?.id ?? null).then((c) => c.id);
    },
    { message: "Certificate recorded" },
  );
}
