"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { TempPasswordDialog, type CreatedEmployee } from "@/components/app/temp-password-dialog";
import { FormDialog } from "@/components/app/form-dialog";
import { ConfirmAction } from "@/components/app/confirm-action";
import type { Option } from "@/components/app/form-builder";
import { candidateSchema, feedbackSchema, hireSchema, interviewSchema, offerSchema, stageChangeSchema, VACANCY_STATUSES, vacancySchema } from "@/lib/validation/recruitment";
import { humanize } from "@/lib/format";
import { applyAction, createOfferAction, hireAction, interviewStatusAction, moveStageAction, offerStatusAction, saveCandidateAction, saveVacancyAction, scheduleInterviewAction, submitFeedbackAction } from "./actions";
import { z } from "zod";

const EMPLOYMENT = ["PERMANENT", "CONTRACT", "TEMPORARY", "PART_TIME", "INTERN"].map((v) => ({ value: v, label: humanize(v) }));

export function VacancyDialog({ org, vacancy }: { org: { departments: Option[]; positions: Option[]; employees: Option[] }; vacancy?: Record<string, unknown> & { id: string } }) {
  return (
    <FormDialog
      title={vacancy ? "Edit vacancy" : "New vacancy"}
      triggerLabel={vacancy ? "Edit vacancy" : "New vacancy"}
      triggerVariant={vacancy ? "outline" : "default"}
      triggerSize={vacancy ? "sm" : "default"}
      schema={vacancySchema}
      action={saveVacancyAction}
      hidden={vacancy ? { id: vacancy.id } : undefined}
      defaultValues={vacancy ?? { title: "", departmentId: "", positionId: null, hiringManagerId: null, employmentType: "PERMANENT", location: "Kuala Lumpur", description: "", requirements: "", salaryMin: "", salaryMax: "", openings: 1, closingDate: "", status: "DRAFT" }}
      fields={[
        { name: "title", label: "Job title", required: true, span: 2 },
        { name: "departmentId", label: "Department", type: "select", options: org.departments, required: true },
        { name: "positionId", label: "Position", type: "select", options: org.positions, allowEmpty: true },
        { name: "hiringManagerId", label: "Hiring manager", type: "select", options: org.employees, allowEmpty: true },
        { name: "employmentType", label: "Employment type", type: "select", options: EMPLOYMENT, required: true },
        { name: "location", label: "Location", required: true },
        { name: "openings", label: "Openings", type: "number", step: "1", required: true },
        { name: "salaryMin", label: "Salary from (RM)", type: "number", step: "0.01" },
        { name: "salaryMax", label: "Salary to (RM)", type: "number", step: "0.01" },
        { name: "closingDate", label: "Closing date", type: "date" },
        { name: "status", label: "Status", type: "select", options: VACANCY_STATUSES.map((s) => ({ value: s, label: humanize(s) })), required: true },
        { name: "description", label: "Role description", type: "textarea", required: true },
        { name: "requirements", label: "Requirements", type: "textarea", required: true },
      ]}
      wide
    />
  );
}

export function CandidateDialog({ vacancies, vacancyId }: { vacancies: Option[]; vacancyId?: string }) {
  return (
    <FormDialog
      title="Add candidate"
      description="Candidate data is personal data under PDPA: collect only what the hiring process needs."
      triggerLabel="Add candidate"
      triggerVariant={vacancyId ? "default" : "outline"}
      triggerSize={vacancyId ? "sm" : "default"}
      schema={candidateSchema}
      action={saveCandidateAction}
      defaultValues={{ firstName: "", lastName: "", email: "", phone: "", currentCompany: "", currentTitle: "", yearsExperience: "", expectedSalary: "", source: "", notes: "", vacancyId: vacancyId ?? null, resume: null }}
      fields={[
        { name: "firstName", label: "First name", required: true },
        { name: "lastName", label: "Last name", required: true },
        { name: "email", label: "Email", type: "email", required: true },
        { name: "phone", label: "Phone" },
        { name: "currentCompany", label: "Current company" },
        { name: "currentTitle", label: "Current title" },
        { name: "yearsExperience", label: "Years of experience", type: "number", step: "1" },
        { name: "expectedSalary", label: "Expected salary (RM)", type: "number", step: "0.01" },
        { name: "source", label: "Source", placeholder: "JobStreet, LinkedIn, referral…" },
        { name: "vacancyId", label: "Apply to vacancy", type: "select", options: vacancies, allowEmpty: true, disabled: !!vacancyId },
        { name: "resume", label: "Résumé", type: "file", accept: ".pdf,.docx", span: 2, description: "PDF or DOCX, up to 10 MB." },
        { name: "notes", label: "Notes", type: "textarea" },
      ]}
      wide
    />
  );
}

const applyClientSchema = z.object({ candidateId: z.string().uuid(), vacancyId: z.string().uuid("Choose a vacancy") });
export function ApplyDialog({ candidateId, vacancies }: { candidateId: string; vacancies: Option[] }) {
  return (
    <FormDialog
      title="Add to another vacancy"
      triggerLabel="Apply to vacancy"
      triggerVariant="outline"
      triggerSize="sm"
      schema={applyClientSchema}
      action={applyAction}
      hidden={{ candidateId }}
      defaultValues={{ vacancyId: "" }}
      fields={[{ name: "vacancyId", label: "Vacancy", type: "select", options: vacancies, required: true, span: 2 }]}
      columns={1}
    />
  );
}

const NEXT: Record<string, string[]> = {
  APPLIED: ["SCREENING", "REJECTED", "WITHDRAWN"],
  SCREENING: ["SHORTLISTED", "REJECTED", "WITHDRAWN"],
  SHORTLISTED: ["REJECTED", "WITHDRAWN"],
  INTERVIEW: ["REJECTED", "WITHDRAWN"],
  OFFERED: ["REJECTED", "WITHDRAWN"],
  REJECTED: ["SCREENING"],
};

export function StageDialog({ applicationId, stage }: { applicationId: string; stage: string }) {
  const options = (NEXT[stage] ?? []).map((s) => ({ value: s, label: s === "SCREENING" && stage === "REJECTED" ? "Reconsider (back to screening)" : humanize(s) }));
  if (!options.length) return null;
  return (
    <FormDialog
      title="Move candidate"
      description="Interview and offer stages are set by scheduling an interview or preparing an offer."
      triggerLabel="Move stage"
      triggerVariant="outline"
      triggerSize="sm"
      schema={stageChangeSchema}
      action={moveStageAction}
      hidden={{ applicationId }}
      defaultValues={{ stage: options[0].value, note: "", rating: "" }}
      fields={[
        { name: "stage", label: "New stage", type: "select", options, required: true },
        { name: "rating", label: "Overall rating (1–5)", type: "select", options: [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n}` })), allowEmpty: true },
        { name: "note", label: "Note", type: "textarea", description: "Required when rejecting. Keep notes factual — candidates may request access to their data under PDPA." },
      ]}
    />
  );
}

export function InterviewDialog({ applicationId, interviewers, round }: { applicationId: string; interviewers: Option[]; round: number }) {
  return (
    <FormDialog
      title="Schedule interview"
      description="Times are Malaysia time. The panel is notified in PeopleHub."
      triggerLabel="Schedule interview"
      triggerSize="sm"
      schema={interviewSchema}
      action={scheduleInterviewAction}
      hidden={{ applicationId }}
      defaultValues={{ scheduledAt: "", durationMinutes: 60, mode: "VIDEO", location: "", round, interviewerIds: [], notes: "" }}
      fields={[
        { name: "scheduledAt", label: "Date & time", type: "datetime-local", required: true },
        { name: "durationMinutes", label: "Duration (minutes)", type: "number", step: "15", required: true },
        { name: "mode", label: "Mode", type: "select", options: [{ value: "VIDEO", label: "Video call" }, { value: "ONSITE", label: "On-site" }, { value: "PHONE", label: "Phone" }], required: true },
        { name: "round", label: "Round", type: "number", step: "1", required: true },
        { name: "location", label: "Location / meeting link", span: 2 },
        { name: "interviewerIds", label: "Interview panel", type: "multiselect", options: interviewers, required: true, span: 2 },
        { name: "notes", label: "Notes for the panel", type: "textarea" },
      ]}
      wide
    />
  );
}

export function InterviewStatusButtons({ id }: { id: string }) {
  return (
    <div className="flex gap-1">
      <ConfirmAction label="No-show" size="xs" variant="ghost" title="Mark as no-show?" action={() => interviewStatusAction({ id, status: "NO_SHOW" })} confirmLabel="Mark no-show" />
      <ConfirmAction label="Cancel" size="xs" variant="ghost" title="Cancel this interview?" action={() => interviewStatusAction({ id, status: "CANCELLED" })} confirmLabel="Cancel interview" />
    </div>
  );
}

export function FeedbackDialog({ interviewId, existing }: { interviewId: string; existing?: boolean }) {
  return (
    <FormDialog
      title="Interview feedback"
      description="Visible to HR and the hiring manager. Assess job-related criteria only."
      triggerLabel={existing ? "Update feedback" : "Give feedback"}
      triggerVariant={existing ? "outline" : "default"}
      triggerSize="xs"
      schema={feedbackSchema}
      action={submitFeedbackAction}
      hidden={{ interviewId }}
      defaultValues={{ rating: "3", recommendation: "HIRE", strengths: "", concerns: "", comments: "" }}
      fields={[
        { name: "rating", label: "Rating", type: "select", options: [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n} — ${["Poor", "Below expectations", "Meets expectations", "Strong", "Outstanding"][n - 1]}` })), required: true },
        { name: "recommendation", label: "Recommendation", type: "select", options: ["STRONG_HIRE", "HIRE", "NO_HIRE", "STRONG_NO_HIRE"].map((v) => ({ value: v, label: humanize(v) })), required: true },
        { name: "strengths", label: "Strengths", type: "textarea" },
        { name: "concerns", label: "Concerns", type: "textarea" },
        { name: "comments", label: "Other comments", type: "textarea" },
      ]}
    />
  );
}

export function OfferDialog({ applicationId, title }: { applicationId: string; title: string }) {
  return (
    <FormDialog
      title="Prepare offer"
      description="The offer starts as a draft. Send the offer letter outside PeopleHub, then record the candidate's response here."
      triggerLabel="Prepare offer"
      triggerSize="sm"
      schema={offerSchema}
      action={createOfferAction}
      hidden={{ applicationId }}
      defaultValues={{ positionTitle: title, offeredSalary: "", startDate: "", expiryDate: "", notes: "" }}
      fields={[
        { name: "positionTitle", label: "Position title", required: true, span: 2 },
        { name: "offeredSalary", label: "Monthly salary (RM)", type: "number", step: "0.01", required: true },
        { name: "startDate", label: "Start date", type: "date", required: true },
        { name: "expiryDate", label: "Offer valid until", type: "date", required: true },
        { name: "notes", label: "Notes", type: "textarea" },
      ]}
    />
  );
}

export function OfferStatusButtons({ id, status }: { id: string; status: string }) {
  const act = (s: "SENT" | "ACCEPTED" | "DECLINED" | "WITHDRAWN" | "EXPIRED", label: string, variant: "default" | "outline" | "ghost" = "outline") => (
    <ConfirmAction key={s} label={label} size="xs" variant={variant} title={`Mark offer as ${s.toLowerCase()}?`} action={() => offerStatusAction({ id, status: s })} confirmLabel={label} />
  );
  if (status === "DRAFT") return <div className="flex gap-1">{[act("SENT", "Mark sent", "default"), act("WITHDRAWN", "Withdraw", "ghost")]}</div>;
  if (status === "SENT") return <div className="flex flex-wrap gap-1">{[act("ACCEPTED", "Accepted", "default"), act("DECLINED", "Declined"), act("EXPIRED", "Expired", "ghost"), act("WITHDRAWN", "Withdraw", "ghost")]}</div>;
  return null;
}

export function HireDialog({ applicationId, email, org }: { applicationId: string; email: string; org: { positions: Option[]; employees: Option[] } }) {
  const router = useRouter();
  const [created, setCreated] = useState<CreatedEmployee | null>(null);
  return (
    <>
    <TempPasswordDialog created={created} />
    <FormDialog
      title="Convert to employee"
      description="Creates the employee record from the candidate and accepted offer (start date, salary, department). Complete the remaining profile afterwards."
      triggerLabel="Convert to employee"
      triggerSize="sm"
      schema={hireSchema}
      action={async (v) => {
        const r = await hireAction(v);
        if (r.ok && r.data) {
          const c = r.data as CreatedEmployee;
          if (c.tempPassword) setCreated(c);
          else router.push(`/employees/${c.id}`);
        }
        return r;
      }}
      hidden={{ applicationId }}
      defaultValues={{ gender: "", dateOfBirth: "", citizenship: "CITIZEN", icNumber: "", passportNo: "", workEmail: "", positionId: null, managerId: null, createAccount: true }}
      fields={[
        { name: "gender", label: "Gender", type: "select", options: [{ value: "MALE", label: "Male" }, { value: "FEMALE", label: "Female" }], required: true },
        { name: "dateOfBirth", label: "Date of birth", type: "date", required: true },
        { name: "citizenship", label: "Citizenship", type: "select", options: ["CITIZEN", "PERMANENT_RESIDENT", "NON_CITIZEN"].map((v) => ({ value: v, label: humanize(v) })), required: true },
        { name: "icNumber", label: "MyKad / MyPR no." },
        { name: "passportNo", label: "Passport no." },
        { name: "workEmail", label: "Work email", type: "email", required: true, placeholder: email.replace(/@.*/, "@company…") },
        { name: "positionId", label: "Position (if different)", type: "select", options: org.positions, allowEmpty: true },
        { name: "managerId", label: "Manager (if different)", type: "select", options: org.employees, allowEmpty: true },
        { name: "createAccount", label: "Create a PeopleHub login", type: "checkbox", span: 2 },
      ]}
      wide
    />
    </>
  );
}
