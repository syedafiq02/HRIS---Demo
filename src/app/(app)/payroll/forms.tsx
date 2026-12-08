"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FormDialog } from "@/components/app/form-dialog";
import { ConfirmAction } from "@/components/app/confirm-action";
import type { Option } from "@/components/app/form-builder";
import { Button } from "@/components/ui/button";
import { openPeriodSchema, ruleVersionSchema, salaryComponentSchema, variableItemSchema, ytdOpeningSchema } from "@/lib/validation/payroll";
import {
  approveRunAction,
  createRuleVersionAction,
  createRunAction,
  deleteVariableItemAction,
  deleteYtdOpeningAction,
  lockRunAction,
  markPaidAction,
  openPeriodAction,
  recalculateRunAction,
  returnRunAction,
  reverseRunAction,
  saveComponentAction,
  saveVariableItemAction,
  saveYtdOpeningAction,
  submitRunAction,
  verifyRuleVersionAction,
} from "./actions";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map((m, i) => ({ value: String(i + 1), label: m }));

export function OpenPeriodDialog({ year, month }: { year: number; month: number }) {
  return (
    <FormDialog
      title="Open payroll period"
      description="Opens a calendar month for payroll. Pay date follows the payroll settings."
      triggerLabel="Open period"
      schema={openPeriodSchema}
      action={openPeriodAction}
      defaultValues={{ year, month: String(month) }}
      fields={[
        { name: "year", label: "Year", type: "number", required: true },
        { name: "month", label: "Month", type: "select", options: MONTHS, required: true },
      ]}
    />
  );
}

export function CalculateRunButton({ periodId }: { periodId: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await createRunAction({ id: periodId });
          if (r.ok) {
            toast.success(r.message ?? "Calculated");
            router.push(`/payroll/runs/${r.data}`);
          } else toast.error(r.error);
        })
      }
    >
      {pending ? "Calculating…" : "Calculate payroll"}
    </Button>
  );
}

/** Workflow buttons; which ones show is decided on the server from status + permissions. */
export function RunWorkflow({ id, status, canProcess, canApprove, isPreparer }: { id: string; status: string; canProcess: boolean; canApprove: boolean; isPreparer: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      {status === "DRAFT" && canProcess && (
        <>
          <ConfirmAction label="Recalculate" title="Recalculate this payroll?" description="All lines are recomputed from current salary structures, attendance, leave and one-off items." action={() => recalculateRunAction({ id })} confirmLabel="Recalculate" />
          <ConfirmAction label="Submit for approval" variant="default" title="Submit for approval?" description="The run is frozen until an approver approves or returns it. A different person must approve it." action={() => submitRunAction({ id })} confirmLabel="Submit" />
        </>
      )}
      {status === "PENDING_APPROVAL" && canApprove && (
        <>
          <ConfirmAction label="Return to draft" title="Return to the preparer?" note="required" notePlaceholder="What needs to change?" action={(note) => returnRunAction({ id, note })} confirmLabel="Return" />
          <ConfirmAction
            label="Approve & publish payslips"
            variant="default"
            disabled={isPreparer}
            title="Approve this payroll?"
            description="Payslips are published to employees immediately. Salary transfer itself happens outside PeopleHub."
            action={() => approveRunAction({ id })}
            confirmLabel="Approve"
          />
        </>
      )}
      {status === "APPROVED" && canApprove && <ConfirmAction label="Mark as paid" variant="default" title="Record payment?" description="Confirm the bank transfer for this payroll has been executed." action={() => markPaidAction({ id })} confirmLabel="Mark paid" />}
      {status === "PAID" && canApprove && <ConfirmAction label="Lock & close period" variant="default" title="Lock this payroll?" description="The period is closed. Further corrections need a reversal." action={() => lockRunAction({ id })} confirmLabel="Lock" />}
      {["APPROVED", "PAID", "LOCKED"].includes(status) && canApprove && (
        <ConfirmAction
          label="Reverse"
          variant="destructive"
          title="Reverse this payroll?"
          description="A negating reversal run is created, the original is marked reversed and the period reopens for a corrected run. Published payslips remain on record."
          note="required"
          notePlaceholder="Reason for reversal (min 10 characters)"
          action={(reason) => reverseRunAction({ id, reason: reason ?? "" })}
          confirmLabel="Reverse payroll"
        />
      )}
    </div>
  );
}

export function VariableItemDialog({ periodId, employees, components }: { periodId: string; employees: Option[]; components: Option[] }) {
  return (
    <FormDialog
      title="Add one-off item"
      description="Bonus, commission, incentive, claim or deduction for this period only."
      triggerLabel="Add item"
      triggerVariant="outline"
      triggerSize="sm"
      schema={variableItemSchema}
      action={saveVariableItemAction}
      hidden={{ periodId }}
      defaultValues={{ employeeId: "", componentId: "", amount: "", note: "" }}
      fields={[
        { name: "employeeId", label: "Employee", type: "select", options: employees, required: true, span: 2 },
        { name: "componentId", label: "Component", type: "select", options: components, required: true },
        { name: "amount", label: "Amount (RM)", type: "number", step: "0.01", required: true },
        { name: "note", label: "Note", type: "textarea" },
      ]}
    />
  );
}

export function DeleteVariableItem({ id }: { id: string }) {
  return <ConfirmAction label="Remove" size="xs" variant="ghost" title="Remove this item?" action={() => deleteVariableItemAction({ id })} confirmLabel="Remove" />;
}

export function YtdOpeningDialog({ employees, year }: { employees: Option[]; year: number }) {
  return (
    <FormDialog
      title="Record year-to-date figures"
      description="Earnings and deductions for this year that were processed outside PeopleHub (previous payroll system, or a new hire's TP3 from the previous employer). Used for PCB in later months."
      triggerLabel="Add YTD figures"
      schema={ytdOpeningSchema}
      action={saveYtdOpeningAction}
      defaultValues={{ employeeId: "", year, throughMonth: "", source: "PREVIOUS_EMPLOYER", normalRemuneration: 0, additionalRemuneration: 0, epfEmployee: 0, pcb: 0, zakat: 0, note: "" }}
      fields={[
        { name: "employeeId", label: "Employee", type: "select", options: employees, required: true, span: 2 },
        { name: "source", label: "Source", type: "select", options: [{ value: "PREVIOUS_EMPLOYER", label: "Previous employer (TP3)" }, { value: "PREVIOUS_SYSTEM", label: "Previous payroll system" }], required: true },
        { name: "year", label: "Year", type: "number", required: true },
        { name: "throughMonth", label: "Covers January to", type: "select", options: MONTHS, required: true },
        { name: "normalRemuneration", label: "Normal remuneration (RM)", type: "number", step: "0.01" },
        { name: "additionalRemuneration", label: "Additional remuneration (RM)", type: "number", step: "0.01", description: "Bonus, arrears, commission paid as additional." },
        { name: "epfEmployee", label: "Employee EPF (RM)", type: "number", step: "0.01" },
        { name: "pcb", label: "PCB deducted (RM)", type: "number", step: "0.01" },
        { name: "zakat", label: "Zakat (RM)", type: "number", step: "0.01" },
        { name: "note", label: "Note", type: "textarea" },
      ]}
      wide
    />
  );
}

export function DeleteYtdOpening({ id }: { id: string }) {
  return <ConfirmAction label="Delete" size="xs" variant="ghost" title="Delete these figures?" action={() => deleteYtdOpeningAction({ id })} confirmLabel="Delete" />;
}

const CATEGORIES = ["FIXED_ALLOWANCE", "VARIABLE_ALLOWANCE", "BONUS", "INCENTIVE", "COMMISSION", "OTHER_DEDUCTION"].map((c) => ({ value: c, label: c.replace(/_/g, " ").toLowerCase().replace(/^./, (x) => x.toUpperCase()) }));

export function ComponentDialog({ component }: { component?: Record<string, unknown> & { id: string; code: string } }) {
  return (
    <FormDialog
      title={component ? `Edit ${component.code}` : "New salary component"}
      description="Flags decide which statutory wages include this component. Check them against EPF Act Third Schedule, SOCSO and LHDN guidance."
      triggerLabel={component ? "Edit" : "New component"}
      triggerVariant={component ? "ghost" : "default"}
      triggerSize={component ? "xs" : "default"}
      schema={salaryComponentSchema}
      action={saveComponentAction}
      hidden={component ? { id: component.id } : undefined}
      defaultValues={
        component ?? { code: "", name: "", type: "EARNING", category: "FIXED_ALLOWANCE", epfApplicable: true, socsoApplicable: true, eisApplicable: true, taxable: true, isAdditionalRemuneration: false, isActive: true, description: "" }
      }
      fields={[
        { name: "code", label: "Code", required: true, disabled: !!component },
        { name: "name", label: "Name", required: true },
        { name: "type", label: "Type", type: "select", options: [{ value: "EARNING", label: "Earning" }, { value: "DEDUCTION", label: "Deduction" }], required: true },
        { name: "category", label: "Category", type: "select", options: CATEGORIES, required: true },
        { name: "epfApplicable", label: "Subject to EPF", type: "checkbox" },
        { name: "socsoApplicable", label: "Subject to SOCSO", type: "checkbox" },
        { name: "eisApplicable", label: "Subject to EIS", type: "checkbox" },
        { name: "taxable", label: "Taxable (PCB)", type: "checkbox" },
        { name: "isAdditionalRemuneration", label: "Additional remuneration for PCB", type: "checkbox" },
        { name: "isActive", label: "Active", type: "checkbox" },
        { name: "description", label: "Description", type: "textarea" },
      ]}
      wide
    />
  );
}

export function RuleVersionDialog({ code, template }: { code: "EPF" | "SOCSO" | "EIS" | "PCB"; template: string }) {
  return (
    <FormDialog
      title={`New ${code} rule version`}
      description="Statutory parameters are data. A new version closes the current one the day before it starts. It stays unverified until someone checks it against the official publication."
      triggerLabel="New version"
      triggerVariant="outline"
      triggerSize="xs"
      schema={ruleVersionSchema}
      action={createRuleVersionAction}
      hidden={{ code }}
      defaultValues={{ version: "", effectiveFrom: "", parameters: template, sourceReference: "", notes: "" }}
      fields={[
        { name: "version", label: "Version label", required: true, placeholder: `${code}-2027.1` },
        { name: "effectiveFrom", label: "Effective from", type: "date", required: true },
        { name: "sourceReference", label: "Official source", required: true, span: 2, placeholder: "Gazette / circular reference and URL" },
        { name: "parameters", label: "Parameters (JSON)", type: "textarea", required: true },
        { name: "notes", label: "Notes", type: "textarea" },
      ]}
      wide
    />
  );
}

export function VerifyRuleButton({ id }: { id: string }) {
  return (
    <ConfirmAction
      label="Mark verified"
      size="xs"
      title="Mark as verified?"
      description="Confirm you have checked every parameter against the official publication cited. This is recorded in the audit log under your name."
      action={() => verifyRuleVersionAction({ id })}
      confirmLabel="I have verified it"
    />
  );
}
