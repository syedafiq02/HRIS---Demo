"use server";

import { z } from "zod";
import { runAction } from "@/server/action";
import { uuid } from "@/lib/validation/common";
import { candidateSchema, feedbackSchema, hireSchema, interviewSchema, offerSchema, offerStatusSchema, stageChangeSchema, vacancySchema } from "@/lib/validation/recruitment";
import { applyToVacancy, createOffer, hireCandidate, moveStage, saveCandidate, saveVacancy, scheduleInterview, setOfferStatus, submitFeedback, updateInterviewStatus } from "@/server/services/recruitment";
import { fromFormFile, storeFile } from "@/server/services/files";

/** <input type="datetime-local"> has no zone; the company works in Malaysia time (UTC+8, no DST). */
const asMyt = (v: string) => (/[zZ]|[+-]\d{2}:?\d{2}$/.test(v) ? v : /T\d{2}:\d{2}$/.test(v) ? `${v}:00+08:00` : `${v}+08:00`);

export async function saveVacancyAction(raw: z.input<typeof vacancySchema>) {
  return runAction(vacancySchema, raw, (i, ctx) => saveVacancy(ctx, i).then((v) => v.id), { permission: "recruitment.manage", message: "Vacancy saved" });
}

export async function saveCandidateAction(raw: z.input<typeof candidateSchema> & { resume?: unknown }) {
  const upload = raw?.resume;
  return runAction(
    candidateSchema,
    raw,
    async (i, ctx) => {
      const file = await fromFormFile(upload);
      const stored = file ? await storeFile(file, { purpose: "CANDIDATE_RESUME", uploadedById: ctx.userId, allowedMimes: ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"] }) : null;
      return saveCandidate(ctx, i, stored?.id ?? null).then((c) => c.id);
    },
    { permission: "recruitment.manage", message: "Candidate saved" },
  );
}

const applySchema = z.object({ candidateId: uuid, vacancyId: uuid });
export async function applyAction(raw: z.input<typeof applySchema>) {
  return runAction(applySchema, raw, (i, ctx) => applyToVacancy(ctx, i.candidateId, i.vacancyId).then((a) => a.id), { permission: "recruitment.manage", message: "Application added" });
}

export async function moveStageAction(raw: z.input<typeof stageChangeSchema>) {
  return runAction(stageChangeSchema, raw, (i, ctx) => moveStage(ctx, i), { permission: "recruitment.manage", message: "Stage updated" });
}

export async function scheduleInterviewAction(raw: z.input<typeof interviewSchema>) {
  const fixed = raw && typeof raw.scheduledAt === "string" ? { ...raw, scheduledAt: asMyt(raw.scheduledAt) } : raw;
  return runAction(interviewSchema, fixed, (i, ctx) => scheduleInterview(ctx, i).then((iv) => iv.id), { permission: "recruitment.manage", message: "Interview scheduled; panel notified" });
}

const ivStatus = z.object({ id: uuid, status: z.enum(["COMPLETED", "CANCELLED", "NO_SHOW"]) });
export async function interviewStatusAction(raw: z.input<typeof ivStatus>) {
  return runAction(ivStatus, raw, (i, ctx) => updateInterviewStatus(ctx, i.id, i.status), { permission: "recruitment.manage", message: "Interview updated" });
}

export async function submitFeedbackAction(raw: z.input<typeof feedbackSchema>) {
  return runAction(feedbackSchema, raw, (i, ctx) => submitFeedback(ctx, i).then((f) => f.id), { permission: ["recruitment.feedback", "recruitment.manage"], message: "Feedback submitted" });
}

export async function createOfferAction(raw: z.input<typeof offerSchema>) {
  return runAction(offerSchema, raw, (i, ctx) => createOffer(ctx, i).then((o) => o.id), { permission: "recruitment.manage", message: "Offer prepared" });
}

export async function offerStatusAction(raw: z.input<typeof offerStatusSchema>) {
  return runAction(offerStatusSchema, raw, (i, ctx) => setOfferStatus(ctx, i.id, i.status), { permission: "recruitment.manage", message: "Offer updated" });
}

export async function hireAction(raw: z.input<typeof hireSchema>) {
  return runAction(hireSchema, raw, (i, ctx) => hireCandidate(ctx, i), { permission: "recruitment.manage", message: "Candidate converted to employee" });
}
