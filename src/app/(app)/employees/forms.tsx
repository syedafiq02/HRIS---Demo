"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Plus, Trash2 } from "lucide-react";
import { TempPasswordDialog, type CreatedEmployee } from "@/components/app/temp-password-dialog";
import { toast } from "sonner";
import { FormBuilder, type FieldSpec, type Option } from "@/components/app/form-builder";
import { FormDialog } from "@/components/app/form-dialog";
import { ConfirmAction } from "@/components/app/confirm-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  bankAccountSchema,
  CHANGE_TYPES,
  CITIZENSHIPS,
  DOCUMENT_CATEGORIES,
  emergencyContactSchema,
  employeeCreateSchema,
  employeeUpdateSchema,
  EMPLOYMENT_TYPES,
  employmentChangeSchema,
  GENDERS,
  MARITAL,
  SEPARATION_TYPES,
  separationSchema,
} from "@/lib/validation/employee";
import { z } from "zod";
import { humanize } from "@/lib/format";
import {
  addBankAccountAction,
  completeSeparationAction,
  createEmployeeAction,
  createSeparationAction,
  decideSeparationAction,
  deleteContactAction,
  recordChangeAction,
  removeDocumentAction,
  revealSensitiveAction,
  saveContactAction,
  saveSalaryAction,
  toggleTaskAction,
  updateEmployeeAction,
  uploadDocumentAction,
} from "./actions";

const opts = (xs: readonly string[]) => xs.map((x) => ({ value: x, label: humanize(x) }));

export type OrgOptions = { departments: Option[]; positions: Option[]; employees: Option[]; schedules: Option[] };

function profileFields(org: OrgOptions, mode: "create" | "edit", masked?: { ic?: string | null; passport?: string | null; tax?: string | null }): FieldSpec[] {
  const keep = (v?: string | null) => (mode === "edit" && v ? `On file ••••${v} — leave blank to keep` : undefined);
  return [
    { name: "h-personal", label: "Personal details", type: "heading" },
    { name: "firstName", label: "First name", required: true },
    { name: "lastName", label: "Last name", required: true },
    { name: "preferredName", label: "Preferred name" },
    { name: "gender", label: "Gender", type: "select", options: opts(GENDERS), required: true },
    { name: "dateOfBirth", label: "Date of birth", type: "date", required: true },
    { name: "maritalStatus", label: "Marital status", type: "select", options: opts(MARITAL), required: true },
    { name: "nationality", label: "Nationality", required: true },
    { name: "citizenship", label: "Citizenship status", type: "select", options: opts(CITIZENSHIPS), required: true },
    { name: "icNumber", label: "MyKad / MyPR number", placeholder: keep(masked?.ic) ?? "900101-14-5678", description: "Stored encrypted. Only HR with sensitive-data access can reveal it." },
    { name: "passportNo", label: "Passport number", placeholder: keep(masked?.passport), description: "Required for non-citizens. Stored encrypted." },
    { name: "h-contact", label: "Contact", type: "heading" },
    { name: "workEmail", label: "Work email", type: "email", required: true },
    { name: "personalEmail", label: "Personal email", type: "email" },
    { name: "phone", label: "Phone", placeholder: "+60 12-345 6789" },
    { name: "addressLine1", label: "Address line 1" },
    { name: "addressLine2", label: "Address line 2" },
    { name: "city", label: "City" },
    { name: "state", label: "State" },
    { name: "postcode", label: "Postcode" },
    { name: "h-job", label: "Employment", type: "heading" },
    { name: "departmentId", label: "Department", type: "select", options: org.departments, allowEmpty: true },
    { name: "positionId", label: "Position", type: "select", options: org.positions, allowEmpty: true },
    { name: "managerId", label: "Reports to", type: "select", options: org.employees, allowEmpty: true },
    { name: "workScheduleId", label: "Work schedule", type: "select", options: org.schedules, allowEmpty: true, description: "Blank uses the company default." },
    { name: "employmentType", label: "Employment type", type: "select", options: opts(EMPLOYMENT_TYPES), required: true },
    { name: "joinDate", label: "Join date", type: "date", required: true },
    { name: "probationEndDate", label: "Probation end date", type: "date" },
    { name: "contractEndDate", label: "Contract end date", type: "date", description: "Required for contract staff." },
    { name: "h-stat", label: "Statutory & tax profile", type: "heading", description: "Used by payroll for EPF, SOCSO, EIS and PCB. Verify against the employee's TP1/TP3 and statutory registrations." },
    { name: "epfNumber", label: "EPF member no." },
    { name: "socsoNumber", label: "SOCSO no." },
    { name: "taxNumber", label: "Income tax no.", placeholder: keep(masked?.tax), description: "Stored encrypted." },
    { name: "childrenCount", label: "Number of children (for PCB)", type: "number", step: "1" },
    { name: "childReliefAmount", label: "Child relief amount (RM / year)", type: "number", step: "0.01", description: "Total qualifying child relief claimed via TP1." },
    { name: "zakatMonthly", label: "Monthly zakat (RM)", type: "number", step: "0.01" },
    { name: "epfEmployeeRateOverride", label: "Employee EPF rate override (%)", type: "number", step: "0.5", description: "Blank = statutory rate. Use only on the employee's written election (KWSP form)." },
    { name: "taxResident", label: "Tax resident in Malaysia", type: "checkbox" },
    { name: "spouseWorking", label: "Spouse is working", type: "checkbox" },
    { name: "disabledSelf", label: "Employee is disabled (OKU)", type: "checkbox" },
    { name: "disabledSpouse", label: "Spouse is disabled (OKU)", type: "checkbox" },
    { name: "eisExempt", label: "Exempt from EIS", type: "checkbox", description: "E.g. age 60+ at first employment, or a category excluded by PERKESO." },
  ];
}

const PROFILE_DEFAULTS = {
  firstName: "",
  lastName: "",
  preferredName: "",
  gender: "",
  dateOfBirth: "",
  maritalStatus: "SINGLE",
  nationality: "Malaysian",
  citizenship: "CITIZEN",
  icNumber: "",
  passportNo: "",
  workEmail: "",
  personalEmail: "",
  phone: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  state: "",
  postcode: "",
  departmentId: null,
  positionId: null,
  managerId: null,
  workScheduleId: null,
  employmentType: "PERMANENT",
  joinDate: "",
  probationEndDate: "",
  contractEndDate: "",
  epfNumber: "",
  socsoNumber: "",
  taxNumber: "",
  taxResident: true,
  spouseWorking: false,
  childrenCount: 0,
  childReliefAmount: 0,
  disabledSelf: false,
  disabledSpouse: false,
  zakatMonthly: 0,
  epfEmployeeRateOverride: "",
  eisExempt: false,
};

export function NewEmployeeForm({ org, canSetSalary, canGrantHr }: { org: OrgOptions; canSetSalary: boolean; canGrantHr: boolean }) {
  const router = useRouter();
  const [created, setCreated] = useState<CreatedEmployee | null>(null);
  const roles = [{ value: "EMPLOYEE", label: "Employee" }, { value: "MANAGER", label: "Manager" }, ...(canGrantHr ? [{ value: "HR_EXECUTIVE", label: "HR Executive" }, { value: "HR_ADMIN", label: "HR Admin" }] : [])];
  const fields: FieldSpec[] = [
    ...profileFields(org, "create"),
    { name: "h-onboard", label: "Onboarding", type: "heading" },
    { name: "status", label: "Initial status", type: "select", options: [{ value: "PROBATION", label: "Probation" }, { value: "ACTIVE", label: "Active (confirmed)" }], required: true },
    ...(canSetSalary ? [{ name: "basicSalary", label: "Basic salary (RM / month)", type: "number", step: "0.01", description: "Creates the first salary structure effective on the join date." } as FieldSpec] : []),
    { name: "createAccount", label: "Create a PeopleHub login for this employee", type: "checkbox", span: 2 },
    { name: "accountRole", label: "Login role", type: "select", options: roles },
  ];
  return (
    <>
      <FormBuilder
        schema={employeeCreateSchema}
        action={createEmployeeAction}
        fields={fields}
        defaultValues={{ ...PROFILE_DEFAULTS, status: "PROBATION", basicSalary: "", createAccount: true, accountRole: "EMPLOYEE" }}
        submitLabel="Create employee"
        onSuccess={(d) => {
          const r = d as CreatedEmployee;
          if (r.tempPassword) setCreated(r);
          else router.push(`/employees/${r.id}`);
        }}
      />
      <TempPasswordDialog created={created} />
    </>
  );
}

export function EditEmployeeForm({ id, org, values, masked }: { id: string; org: OrgOptions; values: Record<string, unknown>; masked: { ic?: string | null; passport?: string | null; tax?: string | null } }) {
  const router = useRouter();
  return (
    <FormBuilder
      schema={employeeUpdateSchema}
      action={updateEmployeeAction}
      fields={profileFields(org, "edit", masked)}
      defaultValues={{ ...PROFILE_DEFAULTS, ...values, icNumber: "", passportNo: "", taxNumber: "" }}
      hidden={{ id }}
      submitLabel="Save changes"
      onSuccess={() => router.push(`/employees/${id}`)}
    />
  );
}

/** Reveal an encrypted identifier on demand; every reveal is audit-logged server-side. */
export function RevealValue({ employeeId, field, masked, bankAccountId }: { employeeId: string; field: "icNumber" | "passportNo" | "taxNumber" | "bankAccount"; masked: string | null; bankAccountId?: string }) {
  const [value, setValue] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!masked) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="font-mono tabular">{value ?? `••••${masked}`}</span>
      <Button
        size="icon-sm"
        variant="ghost"
        className="size-6"
        disabled={pending}
        aria-label={value ? "Hide value" : "Reveal value"}
        onClick={() =>
          value
            ? setValue(null)
            : start(async () => {
                const r = await revealSensitiveAction({ employeeId, field, bankAccountId });
                if (r.ok && r.data) {
                  setValue(r.data);
                  setTimeout(() => setValue(null), 30_000);
                } else if (!r.ok) toast.error(r.error);
              })
        }
      >
        {value ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
      </Button>
    </span>
  );
}

export function EmploymentChangeDialog({ employeeId, org }: { employeeId: string; org: OrgOptions }) {
  return (
    <FormDialog
      title="Record employment change"
      description="Confirmation, promotion, transfer or contract renewal. The change is applied to the profile and kept in the employment history."
      triggerLabel="Record change"
      triggerVariant="outline"
      triggerSize="sm"
      schema={employmentChangeSchema}
      action={recordChangeAction}
      hidden={{ employeeId }}
      defaultValues={{ changeType: "CONFIRMATION", effectiveDate: "", departmentId: null, positionId: null, managerId: null, employmentType: null, status: null, contractEndDate: "", remarks: "" }}
      fields={[
        { name: "changeType", label: "Change", type: "select", options: opts(CHANGE_TYPES), required: true },
        { name: "effectiveDate", label: "Effective date", type: "date", required: true },
        { name: "departmentId", label: "New department", type: "select", options: org.departments, allowEmpty: true },
        { name: "positionId", label: "New position", type: "select", options: org.positions, allowEmpty: true },
        { name: "managerId", label: "New manager", type: "select", options: org.employees, allowEmpty: true },
        { name: "employmentType", label: "Employment type", type: "select", options: opts(EMPLOYMENT_TYPES), allowEmpty: true },
        { name: "status", label: "Status", type: "select", options: opts(["ACTIVE", "PROBATION", "ON_LEAVE"]), allowEmpty: true, description: "Confirmation sets the status to Active automatically." },
        { name: "contractEndDate", label: "New contract end date", type: "date" },
        { name: "remarks", label: "Remarks", type: "textarea", required: true },
      ]}
      wide
    />
  );
}

export function SeparationDialog({ employeeId, self }: { employeeId: string; self?: boolean }) {
  return (
    <FormDialog
      title={self ? "Submit resignation" : "Record separation"}
      description={self ? "HR will review your resignation and confirm your last working day." : "Accepted immediately; an offboarding checklist is created. Complete it on the last working day to disable access."}
      triggerLabel={self ? "Resign" : "Record separation"}
      triggerVariant="outline"
      triggerSize="sm"
      schema={separationSchema}
      action={createSeparationAction}
      hidden={{ employeeId }}
      defaultValues={{ type: "RESIGNATION", noticeDate: "", lastWorkingDate: "", reason: "" }}
      fields={[
        { name: "type", label: "Type", type: "select", options: opts(self ? ["RESIGNATION"] : SEPARATION_TYPES), required: true, span: 2 },
        { name: "noticeDate", label: "Notice date", type: "date", required: true },
        { name: "lastWorkingDate", label: "Last working day", type: "date", required: true },
        { name: "reason", label: "Reason", type: "textarea", required: true },
      ]}
    />
  );
}

export function SeparationDecision({ id }: { id: string }) {
  return (
    <div className="flex gap-2">
      <ConfirmAction label="Accept" size="xs" variant="default" title="Accept resignation?" description="An offboarding checklist will be created." note="optional" action={(note) => decideSeparationAction({ id, approve: true, note })} confirmLabel="Accept" />
      <ConfirmAction label="Reject" size="xs" variant="outline" title="Reject resignation?" note="required" notePlaceholder="Explain to the employee" action={(note) => decideSeparationAction({ id, approve: false, note })} confirmLabel="Reject" />
    </div>
  );
}

export function CompleteSeparationButton({ id }: { id: string }) {
  return (
    <ConfirmAction
      label="Complete separation"
      size="xs"
      variant="destructive"
      title="Complete this separation?"
      description="Sets the final employment status, disables the user's login and signs them out everywhere. Historical records are kept. This cannot be undone here."
      note="optional"
      notePlaceholder="Exit interview notes (optional)"
      confirmLabel="Complete"
      action={(notes) => completeSeparationAction({ id, notes })}
    />
  );
}

export function ChecklistToggle({ id, done, label, disabled }: { id: string; done: boolean; label: string; disabled?: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Checkbox
      checked={done}
      disabled={pending || disabled}
      aria-label={label}
      onCheckedChange={(v) =>
        start(async () => {
          const r = await toggleTaskAction({ id, done: v === true });
          if (!r.ok) toast.error(r.error);
        })
      }
    />
  );
}

export function EmergencyContactDialog({ employeeId, contact }: { employeeId: string; contact?: { id: string; name: string; relationship: string; phone: string; altPhone: string | null; address: string | null } }) {
  return (
    <FormDialog
      title={contact ? "Edit emergency contact" : "Add emergency contact"}
      triggerLabel={contact ? "Edit" : "Add contact"}
      triggerVariant={contact ? "ghost" : "outline"}
      triggerSize="xs"
      schema={emergencyContactSchema}
      action={saveContactAction}
      hidden={{ employeeId, ...(contact ? { id: contact.id } : {}) }}
      defaultValues={{ name: contact?.name ?? "", relationship: contact?.relationship ?? "", phone: contact?.phone ?? "", altPhone: contact?.altPhone ?? "", address: contact?.address ?? "" }}
      fields={[
        { name: "name", label: "Name", required: true },
        { name: "relationship", label: "Relationship", required: true },
        { name: "phone", label: "Phone", required: true },
        { name: "altPhone", label: "Alternative phone" },
        { name: "address", label: "Address", type: "textarea" },
      ]}
    />
  );
}

export function DeleteContactButton({ id }: { id: string }) {
  return <ConfirmAction label={<Trash2 className="size-3.5" />} size="icon-sm" variant="ghost" title="Remove this emergency contact?" confirmLabel="Remove" action={() => deleteContactAction({ id })} />;
}

export function BankAccountDialog({ employeeId, holder }: { employeeId: string; holder: string }) {
  return (
    <FormDialog
      title="Set salary bank account"
      description="The new account becomes the primary account for salary credit. The number is stored encrypted."
      triggerLabel="Change bank account"
      triggerVariant="outline"
      triggerSize="xs"
      schema={bankAccountSchema}
      action={addBankAccountAction}
      hidden={{ employeeId }}
      defaultValues={{ bankName: "", accountNo: "", accountHolder: holder }}
      fields={[
        { name: "bankName", label: "Bank", required: true, span: 2, placeholder: "e.g. Maybank" },
        { name: "accountNo", label: "Account number", required: true },
        { name: "accountHolder", label: "Account holder", required: true },
      ]}
    />
  );
}

const docSchema = z.object({ employeeId: z.string().uuid(), category: z.enum(DOCUMENT_CATEGORIES), title: z.string().trim().min(2, "Enter a title").max(120), expiryDate: z.string().optional().nullable() });
export function UploadDocumentDialog({ employeeId }: { employeeId: string }) {
  return (
    <FormDialog
      title="Upload document"
      description="Files are scanned for type, encrypted at rest and downloadable only by authorised users."
      triggerLabel="Upload document"
      triggerSize="sm"
      schema={docSchema}
      action={uploadDocumentAction}
      hidden={{ employeeId }}
      defaultValues={{ category: "OTHER", title: "", expiryDate: "", file: null }}
      fields={[
        { name: "title", label: "Title", required: true, span: 2 },
        { name: "category", label: "Category", type: "select", options: opts(DOCUMENT_CATEGORIES), required: true },
        { name: "expiryDate", label: "Expiry date", type: "date", description: "For permits, passports, certificates." },
        { name: "file", label: "File", type: "file", required: true, span: 2, description: "PDF, image or DOCX up to 10 MB." },
      ]}
    />
  );
}

export function RemoveDocumentButton({ id }: { id: string }) {
  return <ConfirmAction label="Archive" size="xs" variant="ghost" title="Archive this document?" description="It is hidden from the profile but retained for audit." confirmLabel="Archive" action={() => removeDocumentAction({ id })} />;
}

type Row = { componentId: string; amount: string };
export function SalaryStructureDialog({ employeeId, components, current }: { employeeId: string; components: Option[]; current?: { basicSalary: number; items: { componentId: string; amount: number }[] } }) {
  const [open, setOpen] = useState(false);
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [basic, setBasic] = useState(current ? String(current.basicSalary) : "");
  const [reasonText, setReason] = useState("");
  const [rows, setRows] = useState<Row[]>(current?.items.map((i) => ({ componentId: i.componentId, amount: String(i.amount) })) ?? []);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = () =>
    start(async () => {
      setError(null);
      const r = await saveSalaryAction({ employeeId, effectiveFrom, basicSalary: basic, reason: reasonText, items: rows.filter((x) => x.componentId).map((x) => ({ componentId: x.componentId, amount: x.amount })) });
      if (r.ok) {
        toast.success(r.message ?? "Saved");
        setOpen(false);
      } else setError(r.error);
    });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">New salary structure</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>New salary structure</DialogTitle>
          <DialogDescription>Takes effect from the chosen date; the previous structure is end-dated automatically. Finalised payroll periods cannot be changed.</DialogDescription>
        </DialogHeader>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="sal-eff">Effective from</FieldLabel>
            <Input id="sal-eff" type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="sal-basic">Basic salary (RM)</FieldLabel>
            <Input id="sal-basic" type="number" step="0.01" value={basic} onChange={(e) => setBasic(e.target.value)} />
          </Field>
          <Field className="sm:col-span-2">
            <FieldLabel htmlFor="sal-reason">Reason</FieldLabel>
            <Input id="sal-reason" value={reasonText} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Annual increment 2027" />
          </Field>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">Fixed allowances & deductions</p>
          {rows.map((row, i) => (
            <div key={i} className="flex items-center gap-2">
              <select aria-label="Component" className="h-9 flex-1 rounded-md border bg-white px-2 text-sm" value={row.componentId} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, componentId: e.target.value } : x)))}>
                <option value="">Select component…</option>
                {components.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <Input aria-label="Amount" type="number" step="0.01" className="w-32" value={row.amount} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
              <Button size="icon-sm" variant="ghost" aria-label="Remove line" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button size="xs" variant="outline" onClick={() => setRows([...rows, { componentId: "", amount: "" }])}>
            <Plus /> Add line
          </Button>
        </div>
        <DialogFooter>
          <Button onClick={submit} disabled={pending}>
            {pending ? "Saving…" : "Save structure"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
