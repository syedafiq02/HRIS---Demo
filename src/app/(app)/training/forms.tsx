"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { FormDialog } from "@/components/app/form-dialog";
import { ConfirmAction } from "@/components/app/confirm-action";
import type { Option } from "@/components/app/form-builder";
import { Checkbox } from "@/components/ui/checkbox";
import { assignSchema, certificateSchema, completeSchema, programmeSchema, sessionSchema } from "@/lib/validation/training";
import { assignAction, attendanceAction, cancelEnrollmentAction, certificateAction, completeAction, registerAction, saveProgrammeAction, addSessionAction } from "./actions";

const STATUSES = ["PLANNED", "OPEN", "IN_PROGRESS", "COMPLETED", "CANCELLED"].map((s) => ({ value: s, label: s.charAt(0) + s.slice(1).toLowerCase().replace("_", " ") }));

export function ProgrammeDialog({ categories, programme }: { categories: Option[]; programme?: Record<string, unknown> & { id: string } }) {
  return (
    <FormDialog
      title={programme ? "Edit programme" : "New training programme"}
      triggerLabel={programme ? "Edit programme" : "New programme"}
      triggerVariant={programme ? "outline" : "default"}
      triggerSize={programme ? "sm" : "default"}
      schema={programmeSchema}
      action={saveProgrammeAction}
      hidden={programme ? { id: programme.id } : undefined}
      defaultValues={programme ?? { title: "", categoryId: "", description: "", provider: "", trainer: "", mode: "CLASSROOM", location: "", startDate: "", endDate: "", durationHours: 8, capacity: 20, cost: 0, skills: "", isMandatory: false, hrdfClaimable: false, status: "PLANNED" }}
      fields={[
        { name: "title", label: "Title", required: true, span: 2 },
        { name: "categoryId", label: "Category", type: "select", options: categories, required: true },
        { name: "status", label: "Status", type: "select", options: STATUSES, required: true, description: "Employees can self-register while Open." },
        { name: "provider", label: "Provider" },
        { name: "trainer", label: "Trainer" },
        { name: "mode", label: "Mode", type: "select", options: [{ value: "CLASSROOM", label: "Classroom" }, { value: "ONLINE", label: "Online" }, { value: "HYBRID", label: "Hybrid" }], required: true },
        { name: "location", label: "Location / link" },
        { name: "startDate", label: "Start date", type: "date", required: true },
        { name: "endDate", label: "End date", type: "date", required: true },
        { name: "durationHours", label: "Duration (hours)", type: "number", step: "0.5", required: true },
        { name: "capacity", label: "Capacity", type: "number", step: "1", required: true },
        { name: "cost", label: "Cost per participant (RM)", type: "number", step: "0.01" },
        { name: "skills", label: "Skills developed", placeholder: "Comma-separated, e.g. Excel, Reporting" },
        { name: "isMandatory", label: "Mandatory training", type: "checkbox" },
        { name: "hrdfClaimable", label: "HRD Corp claimable", type: "checkbox", description: "Claims are submitted through HRD Corp separately." },
        { name: "description", label: "Description", type: "textarea", required: true },
      ]}
      wide
    />
  );
}

export function SessionDialog({ programmeId }: { programmeId: string }) {
  return (
    <FormDialog
      title="Add session"
      description="Times are Malaysia time."
      triggerLabel="Add session"
      triggerVariant="outline"
      triggerSize="sm"
      schema={sessionSchema}
      action={addSessionAction}
      hidden={{ programmeId }}
      defaultValues={{ title: "", startsAt: "", endsAt: "", location: "" }}
      fields={[
        { name: "title", label: "Title", required: true, span: 2 },
        { name: "startsAt", label: "Starts", type: "datetime-local", required: true },
        { name: "endsAt", label: "Ends", type: "datetime-local", required: true },
        { name: "location", label: "Location", span: 2 },
      ]}
    />
  );
}

export function AssignDialog({ programmeId, employees }: { programmeId: string; employees: Option[] }) {
  return (
    <FormDialog
      title="Assign participants"
      description="Participants beyond capacity are waitlisted and promoted automatically when a seat opens."
      triggerLabel="Assign participants"
      triggerSize="sm"
      schema={assignSchema}
      action={assignAction}
      hidden={{ programmeId }}
      defaultValues={{ employeeIds: [] }}
      fields={[{ name: "employeeIds", label: "Employees", type: "multiselect", options: employees, required: true, span: 2 }]}
      columns={1}
    />
  );
}

export function RegisterButton({ id, full }: { id: string; full: boolean }) {
  return (
    <ConfirmAction
      label={full ? "Join waitlist" : "Register"}
      size="xs"
      variant="default"
      title={full ? "Join the waitlist?" : "Register for this programme?"}
      description={full ? "The programme is full. You will be registered automatically if a seat opens." : "Your manager can see your registration."}
      action={() => registerAction({ id })}
      confirmLabel={full ? "Join waitlist" : "Register"}
    />
  );
}

export function CancelEnrollmentButton({ id }: { id: string }) {
  return <ConfirmAction label="Cancel" size="xs" variant="ghost" title="Cancel this enrolment?" description="Your seat goes to the next person on the waitlist." action={() => cancelEnrollmentAction({ id })} confirmLabel="Cancel enrolment" />;
}

export function AttendanceCheckbox({ sessionId, enrollmentId, present, label }: { sessionId: string; enrollmentId: string; present: boolean; label: string }) {
  const [pending, start] = useTransition();
  return (
    <Checkbox
      checked={present}
      disabled={pending}
      aria-label={label}
      onCheckedChange={(v) =>
        start(async () => {
          const r = await attendanceAction({ sessionId, enrollmentId, present: v === true });
          if (!r.ok) toast.error(r.error);
        })
      }
    />
  );
}

export function OutcomeDialog({ enrollmentId, name }: { enrollmentId: string; name: string }) {
  return (
    <FormDialog
      title={`Record outcome — ${name}`}
      description="Completion updates the employee's skills profile from the programme's skill tags."
      triggerLabel="Outcome"
      triggerVariant="ghost"
      triggerSize="xs"
      schema={completeSchema}
      action={completeAction}
      hidden={{ enrollmentId }}
      defaultValues={{ status: "COMPLETED", score: "", feedback: "" }}
      fields={[
        { name: "status", label: "Outcome", type: "select", options: [{ value: "COMPLETED", label: "Completed" }, { value: "ATTENDED", label: "Attended (no assessment)" }, { value: "FAILED", label: "Failed" }, { value: "NO_SHOW", label: "No-show" }], required: true },
        { name: "score", label: "Assessment score (%)", type: "number", step: "1" },
        { name: "feedback", label: "Feedback", type: "textarea" },
      ]}
    />
  );
}

export function CertificateDialog({ employeeId }: { employeeId: string }) {
  return (
    <FormDialog
      title="Add certificate"
      triggerLabel="Add certificate"
      triggerVariant="outline"
      triggerSize="sm"
      schema={certificateSchema}
      action={certificateAction}
      hidden={{ employeeId }}
      defaultValues={{ title: "", issuer: "", issuedDate: "", expiryDate: "", credentialId: "", file: null }}
      fields={[
        { name: "title", label: "Certificate", required: true, span: 2 },
        { name: "issuer", label: "Issuer", required: true },
        { name: "credentialId", label: "Credential ID" },
        { name: "issuedDate", label: "Issued", type: "date", required: true },
        { name: "expiryDate", label: "Expires", type: "date" },
        { name: "file", label: "Copy of certificate", type: "file", span: 2 },
      ]}
    />
  );
}
