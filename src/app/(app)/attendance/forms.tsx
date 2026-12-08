"use client";

import { FormDialog } from "@/components/app/form-dialog";
import { ConfirmAction } from "@/components/app/confirm-action";
import { correctionSchema, hrAdjustmentSchema, overtimeRequestSchema } from "@/lib/validation/attendance";
import { cancelOvertimeAction, hrAdjustAction, requestCorrectionAction, requestOvertimeAction } from "./actions";
import type { Option } from "@/components/app/form-builder";

export function CorrectionDialog({ defaultDate }: { defaultDate?: string }) {
  return (
    <FormDialog
      title="Request attendance correction"
      description="For a missed or wrong clock-in/out. Your manager or HR reviews the request; the original record is kept."
      triggerLabel="Request correction"
      triggerVariant="outline"
      schema={correctionSchema}
      action={requestCorrectionAction}
      defaultValues={{ workDate: defaultDate ?? "", clockIn: "", clockOut: "", clockOutNextDay: false, reason: "" }}
      fields={[
        { name: "workDate", label: "Date", type: "date", required: true, span: 2 },
        { name: "clockIn", label: "Correct clock-in (HH:mm)", type: "time", description: "Leave blank to keep the recorded time" },
        { name: "clockOut", label: "Correct clock-out (HH:mm)", type: "time" },
        { name: "clockOutNextDay", label: "Clock-out was after midnight (next day)", type: "checkbox", span: 2 },
        { name: "reason", label: "Reason", type: "textarea", required: true, placeholder: "e.g. Forgot to clock out after the client meeting" },
      ]}
      submitLabel="Submit request"
    />
  );
}

export function OvertimeDialog({ defaultDate }: { defaultDate?: string }) {
  return (
    <FormDialog
      title="Claim overtime"
      description="You can claim up to the overtime recorded by your clock-out for that day. Rates follow the Employment Act (1.5× normal day, 2× rest day, 3× public holiday)."
      triggerLabel="Claim overtime"
      triggerVariant="outline"
      schema={overtimeRequestSchema}
      action={requestOvertimeAction}
      defaultValues={{ workDate: defaultDate ?? "", minutes: "", reason: "" }}
      fields={[
        { name: "workDate", label: "Date worked", type: "date", required: true },
        { name: "minutes", label: "Minutes", type: "number", required: true, step: "15", description: "Minimum 15 minutes" },
        { name: "reason", label: "Work performed", type: "textarea", required: true },
      ]}
      submitLabel="Submit claim"
    />
  );
}

export function CancelOvertimeButton({ id }: { id: string }) {
  return <ConfirmAction label="Cancel" size="xs" variant="ghost" title="Cancel this overtime claim?" action={() => cancelOvertimeAction(id)} confirmLabel="Cancel claim" />;
}

export function HrAdjustDialog({ employees, defaultEmployeeId, defaultDate }: { employees: Option[]; defaultEmployeeId?: string; defaultDate?: string }) {
  return (
    <FormDialog
      title="Adjust attendance"
      description="Direct HR adjustment. A reason is mandatory and the before/after values are written to the audit log. You cannot adjust your own record."
      triggerLabel="Adjust attendance"
      triggerVariant="outline"
      schema={hrAdjustmentSchema}
      action={hrAdjustAction}
      defaultValues={{ employeeId: defaultEmployeeId ?? "", workDate: defaultDate ?? "", clockIn: "", clockOut: "", clockOutNextDay: false, reason: "" }}
      fields={[
        { name: "employeeId", label: "Employee", type: "select", options: employees, required: true, span: 2 },
        { name: "workDate", label: "Date", type: "date", required: true, span: 2 },
        { name: "clockIn", label: "Clock-in (HH:mm)", type: "time" },
        { name: "clockOut", label: "Clock-out (HH:mm)", type: "time" },
        { name: "clockOutNextDay", label: "Clock-out on next day", type: "checkbox", span: 2 },
        { name: "reason", label: "Reason", type: "textarea", required: true },
      ]}
      submitLabel="Save adjustment"
    />
  );
}
