"use client";

import { FormDialog } from "@/components/app/form-dialog";
import { ConfirmAction } from "@/components/app/confirm-action";
import type { Option } from "@/components/app/form-builder";
import { balanceAdjustSchema, leaveApplySchema } from "@/lib/validation/leave";
import { adjustBalanceAction, allocateYearAction, applyLeaveAction, cancelLeaveAction } from "./actions";

export function ApplyLeaveDialog({ types }: { types: (Option & { note?: string })[] }) {
  return (
    <FormDialog
      title="Apply for leave"
      description="Weekends and public holidays are excluded automatically. Your manager approves first, then HR."
      triggerLabel="Apply leave"
      schema={leaveApplySchema}
      action={applyLeaveAction}
      defaultValues={{ leaveTypeId: "", startDate: "", endDate: "", dayPortion: "FULL", reason: "", attachment: null }}
      fields={[
        { name: "leaveTypeId", label: "Leave type", type: "select", options: types, required: true, span: 2 },
        { name: "startDate", label: "Start date", type: "date", required: true },
        { name: "endDate", label: "End date", type: "date", required: true },
        { name: "dayPortion", label: "Duration", type: "select", options: [{ value: "FULL", label: "Full day(s)" }, { value: "AM", label: "Half day — morning" }, { value: "PM", label: "Half day — afternoon" }], span: 2, description: "Half-day leave must start and end on the same date." },
        { name: "reason", label: "Reason", type: "textarea", required: true },
        { name: "attachment", label: "Supporting document", type: "file", span: 2, description: "Required for medical and hospitalisation leave. PDF, image or DOCX up to 10 MB." },
      ]}
      submitLabel="Submit application"
    />
  );
}

export function CancelLeaveButton({ id, label = "Cancel" }: { id: string; label?: string }) {
  return (
    <ConfirmAction
      label={label}
      size="xs"
      variant="ghost"
      title="Cancel this leave?"
      description="Pending days are released immediately. Cancelling approved leave restores your balance."
      note="required"
      notePlaceholder="Reason for cancelling"
      confirmLabel="Cancel leave"
      action={(reason) => cancelLeaveAction({ id, reason: reason ?? "" })}
    />
  );
}

export function AdjustBalanceDialog({ employees, types, year }: { employees: Option[]; types: Option[]; year: number }) {
  return (
    <FormDialog
      title="Adjust leave balance"
      description="Adds or removes days with a recorded reason (e.g. replacement leave). The change is kept in the employee's leave ledger."
      triggerLabel="Adjust balance"
      triggerVariant="outline"
      schema={balanceAdjustSchema}
      action={adjustBalanceAction}
      defaultValues={{ employeeId: "", leaveTypeId: "", year, days: "", note: "" }}
      fields={[
        { name: "employeeId", label: "Employee", type: "select", options: employees, required: true, span: 2 },
        { name: "leaveTypeId", label: "Leave type", type: "select", options: types, required: true },
        { name: "year", label: "Year", type: "number", required: true },
        { name: "days", label: "Days (+/-)", type: "number", step: "0.5", required: true, description: "Use negative numbers to deduct" },
        { name: "note", label: "Reason", type: "textarea", required: true },
      ]}
    />
  );
}

export function AllocateYearButton({ year }: { year: number }) {
  return (
    <ConfirmAction
      label={`Allocate ${year} entitlements`}
      title={`Allocate leave entitlements for ${year}?`}
      description="Creates balances for every active employee from the leave policies and carries forward unused annual leave within policy limits. Existing balances are not changed."
      confirmLabel="Allocate"
      action={() => allocateYearAction({ year })}
    />
  );
}
