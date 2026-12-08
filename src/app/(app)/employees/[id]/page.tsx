import type { Metadata } from "next";
import Link from "next/link";
import { FileText, Pencil } from "lucide-react";
import { db } from "@/lib/db";
import { requireAuth, can, canAny } from "@/server/auth/current";
import { assertUuidParam, loadOr404 } from "@/server/page";
import { getEmployeeProfile, listDocuments } from "@/server/services/employees";
import { getSalaryHistory } from "@/server/services/payroll";
import { orgOptions } from "@/server/services/organization";
import { DescriptionList, EmptyState, PageHeader, Section, StatusBadge } from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fmtDate, fmtDateTime, fmtMoney, humanize, initials } from "@/lib/format";
import { spEnum } from "@/lib/search-params";
import { fromDbDate, todayISO } from "@/lib/time";
import {
  BankAccountDialog,
  ChecklistToggle,
  CompleteSeparationButton,
  DeleteContactButton,
  EmergencyContactDialog,
  EmploymentChangeDialog,
  RemoveDocumentButton,
  RevealValue,
  SalaryStructureDialog,
  SeparationDecision,
  SeparationDialog,
  UploadDocumentDialog,
} from "../forms";

export const metadata: Metadata = { title: "Employee profile" };
const TABS = ["overview", "employment", "lifecycle", "documents", "salary", "contacts"] as const;
type Tab = (typeof TABS)[number];

const d = (v: Date | null | undefined) => (v ? fmtDate(fromDbDate(v)) : "—");
const yesNo = (b: boolean) => (b ? "Yes" : "No");

export default async function EmployeeProfilePage({ params, searchParams }: PageProps<"/employees/[id]">) {
  const id = assertUuidParam((await params).id);
  const ctx = await requireAuth();
  const { employee: e, access } = await loadOr404(getEmployeeProfile(ctx, id));
  const canSalary = canAny(ctx, "payroll.view", "salary.manage");
  const visible: Tab[] = TABS.filter((t) => {
    if (t === "salary") return canSalary;
    if (t === "documents") return access.isSelf || access.canManageDocuments;
    if (t === "lifecycle") return access.isHr || access.canLifecycle;
    if (t === "contacts") return access.isSelf || access.isHr;
    return true;
  });
  const tab = spEnum(await searchParams, "tab", visible) ?? "overview";
  const name = `${e.firstName} ${e.lastName}`;

  return (
    <>
      <PageHeader
        title={name}
        back={access.isHr || can(ctx, "employee.view.team") ? { href: "/employees", label: "Employees" } : undefined}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span>{e.employeeNo}</span>·<span>{e.position?.title ?? "No position"}</span>·<span>{e.department?.name ?? "No department"}</span>
            <StatusBadge status={e.status} />
          </span>
        }
        actions={
          access.canEdit ? (
            <Button asChild variant="outline">
              <Link href={`/employees/${id}/edit`}>
                <Pencil /> Edit
              </Link>
            </Button>
          ) : undefined
        }
      />
      <Tabs value={tab} className="mb-4">
        <TabsList>
          {visible.map((t) => (
            <TabsTrigger key={t} value={t} asChild>
              <Link href={`/employees/${id}?tab=${t}`}>{t === "contacts" ? "Contacts & bank" : humanize(t)}</Link>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {tab === "overview" && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <Section title="Personal">
              <DescriptionList
                items={[
                  { label: "Full name", value: name + (e.preferredName ? ` ("${e.preferredName}")` : "") },
                  { label: "Gender", value: humanize(e.gender) },
                  { label: "Date of birth", value: access.showStatutory ? d(e.dateOfBirth) : "Restricted" },
                  { label: "Marital status", value: humanize(e.maritalStatus) },
                  { label: "Nationality", value: `${e.nationality} (${humanize(e.citizenship)})` },
                  { label: "MyKad / MyPR", value: access.canRevealSensitive ? <RevealValue employeeId={id} field="icNumber" masked={e.icNumberLast4} /> : e.icNumberLast4 ? "Restricted" : "—" },
                  { label: "Passport", value: access.canRevealSensitive ? <RevealValue employeeId={id} field="passportNo" masked={e.passportLast4} /> : e.passportLast4 ? "Restricted" : "—" },
                ]}
              />
            </Section>
            <Section title="Contact">
              <DescriptionList
                items={[
                  { label: "Work email", value: e.workEmail },
                  { label: "Phone", value: e.phone ?? "—" },
                  { label: "Personal email", value: access.showStatutory ? (e.personalEmail ?? "—") : "Restricted" },
                  { label: "Address", value: access.showStatutory ? [e.addressLine1, e.addressLine2, [e.postcode, e.city].filter(Boolean).join(" "), e.state].filter(Boolean).join(", ") || "—" : "Restricted" },
                ]}
              />
            </Section>
            {access.showStatutory && (
              <Section title="Statutory & tax" description="Used by payroll for EPF, SOCSO, EIS and PCB.">
                <DescriptionList
                  columns={3}
                  items={[
                    { label: "EPF no.", value: e.epfNumber ?? "—" },
                    { label: "SOCSO no.", value: e.socsoNumber ?? "—" },
                    { label: "Income tax no.", value: access.canRevealSensitive ? <RevealValue employeeId={id} field="taxNumber" masked={e.taxNumberLast4} /> : "Restricted" },
                    { label: "Tax resident", value: yesNo(e.taxResident) },
                    { label: "Spouse working", value: yesNo(e.spouseWorking) },
                    { label: "Children", value: e.childrenCount },
                    { label: "Child relief", value: fmtMoney(e.childReliefAmount) },
                    { label: "Monthly zakat", value: fmtMoney(e.zakatMonthly) },
                    { label: "EPF rate override", value: e.epfEmployeeRateOverride === null ? "Statutory" : `${e.epfEmployeeRateOverride}%` },
                    { label: "OKU (self / spouse)", value: `${yesNo(e.disabledSelf)} / ${yesNo(e.disabledSpouse)}` },
                    { label: "EIS exempt", value: yesNo(e.eisExempt) },
                  ]}
                />
              </Section>
            )}
          </div>
          <div className="space-y-4">
            <Section>
              <div className="mb-4 flex items-center gap-3 border-b pb-4">
                <span className="flex size-12 items-center justify-center rounded-full bg-[#25496d] text-base font-semibold text-white">{initials(name)}</span>
                <div className="min-w-0">
                  <p className="truncate font-semibold">{name}</p>
                  <p className="truncate text-sm text-muted-foreground">{e.position?.title ?? "—"}</p>
                </div>
              </div>
              <DescriptionList
                columns={1}
                items={[
                  { label: "Employment type", value: humanize(e.employmentType) },
                  { label: "Joined", value: d(e.joinDate) },
                  { label: "Probation ends", value: d(e.probationEndDate) },
                  { label: "Confirmed", value: d(e.confirmationDate) },
                  ...(e.contractEndDate ? [{ label: "Contract ends", value: d(e.contractEndDate) }] : []),
                  ...(e.exitDate ? [{ label: "Exit date", value: d(e.exitDate) }] : []),
                  {
                    label: "Reports to",
                    value: e.manager ? (
                      <Link className="text-primary hover:underline" href={`/employees/${e.manager.id}`}>
                        {e.manager.firstName} {e.manager.lastName}
                      </Link>
                    ) : (
                      "—"
                    ),
                  },
                  { label: "Work schedule", value: e.workSchedule?.name ?? "Company default" },
                ]}
              />
            </Section>
            {e.directReports.length > 0 && (
              <Section title={`Direct reports (${e.directReports.length})`}>
                <ul className="space-y-2 text-sm">
                  {e.directReports.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-2">
                      <Link href={`/employees/${r.id}`} className="truncate hover:underline">
                        {r.firstName} {r.lastName}
                      </Link>
                      <StatusBadge status={r.status} />
                    </li>
                  ))}
                </ul>
              </Section>
            )}
            {access.isHr && (
              <Section title="System access">
                {e.user ? (
                  <DescriptionList
                    columns={1}
                    items={[
                      { label: "Login", value: e.user.email },
                      { label: "Roles", value: e.user.roles.map((r) => humanize(r.role.name)).join(", ") || "—" },
                      { label: "Status", value: <StatusBadge tone={e.user.isActive ? "success" : "neutral"} label={e.user.isActive ? "Active" : "Disabled"} /> },
                      { label: "Last sign-in", value: e.user.lastLoginAt ? fmtDateTime(e.user.lastLoginAt) : "Never" },
                    ]}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">No PeopleHub login.</p>
                )}
              </Section>
            )}
          </div>
        </div>
      )}

      {tab === "employment" && <EmploymentTab e={e} canLifecycle={access.canLifecycle} />}
      {tab === "lifecycle" && <LifecycleTab e={e} canLifecycle={access.canLifecycle} />}
      {tab === "documents" && <DocumentsTab employeeId={id} ctx={ctx} canManage={access.canManageDocuments} />}
      {tab === "salary" && <SalaryTab employeeId={id} ctx={ctx} canManage={access.canManageSalary && !access.isSelf} />}
      {tab === "contacts" && <ContactsTab e={e} canEdit={access.isSelf || access.canEdit} canBank={access.canEdit && can(ctx, "employee.sensitive.view")} canReveal={access.canRevealSensitive} />}
    </>
  );
}

type Profile = Awaited<ReturnType<typeof getEmployeeProfile>>["employee"];
type Ctx = Awaited<ReturnType<typeof requireAuth>>;

async function EmploymentTab({ e, canLifecycle }: { e: Profile; canLifecycle: boolean }) {
  const org = canLifecycle ? await orgOptions() : null;
  const separated = e.status === "RESIGNED" || e.status === "TERMINATED";
  return (
    <div className="space-y-4">
      <Section contentClassName="px-0 py-0" title="Employment history" actions={org && !separated ? <EmploymentChangeDialog employeeId={e.id} org={org} /> : undefined}>
        {e.employmentRecords.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Effective</TableHead>
                <TableHead>Change</TableHead>
                <TableHead>Position</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Manager</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="pr-5">Remarks</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {e.employmentRecords.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="pl-5 tabular">{d(r.effectiveDate)}</TableCell>
                  <TableCell className="font-medium">{humanize(r.changeType)}</TableCell>
                  <TableCell>{r.positionTitle ?? "—"}</TableCell>
                  <TableCell>{r.departmentName ?? "—"}</TableCell>
                  <TableCell>{r.managerName ?? "—"}</TableCell>
                  <TableCell>{r.status ? <StatusBadge status={r.status} /> : "—"}</TableCell>
                  <TableCell className="max-w-72 truncate pr-5 text-muted-foreground" title={r.remarks ?? undefined}>
                    {r.remarks ?? ""}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState title="No employment history yet" />
        )}
      </Section>
      <Section contentClassName="px-0 py-0" title="Contracts">
        {e.contracts.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Title</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Start</TableHead>
                <TableHead>End</TableHead>
                <TableHead className="pr-5">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {e.contracts.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="pl-5 font-medium">{c.title}</TableCell>
                  <TableCell>{humanize(c.contractType)}</TableCell>
                  <TableCell className="tabular">{d(c.startDate)}</TableCell>
                  <TableCell className="tabular">{d(c.endDate)}</TableCell>
                  <TableCell className="pr-5">
                    <StatusBadge status={c.status} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState title="No contracts on file" />
        )}
      </Section>
    </div>
  );
}

function LifecycleTab({ e, canLifecycle }: { e: Profile; canLifecycle: boolean }) {
  const active = ["ACTIVE", "PROBATION", "ON_LEAVE"].includes(e.status);
  const openSep = e.separations.find((s) => s.status === "PENDING" || s.status === "APPROVED");
  const today = todayISO();
  const groups = (["ONBOARDING", "OFFBOARDING"] as const).map((k) => ({ kind: k, tasks: e.checklistTasks.filter((t) => t.kind === k) })).filter((g) => g.tasks.length);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {groups.map((g) => {
        const done = g.tasks.filter((t) => t.completedAt).length;
        return (
          <Section key={g.kind} title={`${humanize(g.kind)} checklist`} description={`${done} of ${g.tasks.length} completed`}>
            <ul className="divide-y">
              {g.tasks.map((t) => {
                const overdue = !t.completedAt && t.dueDate && fromDbDate(t.dueDate) < today;
                return (
                  <li key={t.id} className="flex items-start gap-3 py-2.5">
                    <ChecklistToggle id={t.id} done={!!t.completedAt} label={t.title} disabled={!canLifecycle} />
                    <div className="min-w-0 flex-1">
                      <p className={t.completedAt ? "text-sm text-muted-foreground line-through" : "text-sm"}>{t.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {t.owner ?? "—"}
                        {t.dueDate && <> · due {d(t.dueDate)}</>}
                        {overdue && <span className="ml-1 font-medium text-red-600">overdue</span>}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Section>
        );
      })}
      <Section title="Separation" className="lg:col-span-2" actions={canLifecycle && active && !openSep ? <SeparationDialog employeeId={e.id} /> : undefined} contentClassName="px-0 py-0">
        {e.separations.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Type</TableHead>
                <TableHead>Notice</TableHead>
                <TableHead>Last day</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="pr-5 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {e.separations.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="pl-5 font-medium">{humanize(s.type)}</TableCell>
                  <TableCell className="tabular">{d(s.noticeDate)}</TableCell>
                  <TableCell className="tabular">{d(s.lastWorkingDate)}</TableCell>
                  <TableCell className="max-w-72 truncate" title={s.reason}>
                    {s.reason}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={s.status} />
                  </TableCell>
                  <TableCell className="pr-5 text-right">
                    {canLifecycle && s.status === "PENDING" && <SeparationDecision id={s.id} />}
                    {canLifecycle && s.status === "APPROVED" && <CompleteSeparationButton id={s.id} />}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState title="No separation records" description={active ? "Record a resignation, termination or contract end when it happens." : undefined} />
        )}
      </Section>
    </div>
  );
}

async function DocumentsTab({ employeeId, ctx, canManage }: { employeeId: string; ctx: Ctx; canManage: boolean }) {
  const docs = await listDocuments(ctx, employeeId);
  const today = todayISO();
  return (
    <Section title="Documents" contentClassName="px-0 py-0" actions={canManage ? <UploadDocumentDialog employeeId={employeeId} /> : undefined}>
      {docs.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">Document</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Uploaded</TableHead>
              <TableHead>Expiry</TableHead>
              <TableHead className="pr-5 text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {docs.map((doc) => {
              const exp = doc.expiryDate ? fromDbDate(doc.expiryDate) : null;
              return (
                <TableRow key={doc.id}>
                  <TableCell className="pl-5">
                    <a href={`/api/files/${doc.fileId}`} className="flex items-center gap-2 font-medium hover:underline">
                      <FileText className="size-4 text-muted-foreground" /> {doc.title}
                    </a>
                    <span className="block pl-6 text-xs text-muted-foreground">
                      {doc.file.originalName} · {(doc.file.sizeBytes / 1024).toFixed(0)} KB
                    </span>
                  </TableCell>
                  <TableCell>{humanize(doc.category)}</TableCell>
                  <TableCell className="tabular">{fmtDate(doc.createdAt.toISOString().slice(0, 10))}</TableCell>
                  <TableCell className="tabular">{exp ? <span className={exp < today ? "font-medium text-red-600" : undefined}>{fmtDate(exp)}</span> : "—"}</TableCell>
                  <TableCell className="pr-5 text-right">{canManage && <RemoveDocumentButton id={doc.id} />}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : (
        <EmptyState icon={<FileText />} title="No documents" description={canManage ? "Upload contracts, IDs and certificates here." : undefined} />
      )}
    </Section>
  );
}

async function SalaryTab({ employeeId, ctx, canManage }: { employeeId: string; ctx: Ctx; canManage: boolean }) {
  const history = await getSalaryHistory(ctx, employeeId);
  const components = canManage ? await db.salaryComponent.findMany({ where: { isActive: true, category: { not: "BASIC" } }, orderBy: { code: "asc" } }) : [];
  const current = history.find((h) => !h.effectiveTo) ?? history[0];
  return (
    <Section
      title="Salary structures"
      description="Basic salary and fixed monthly components. Variable items (overtime, bonuses, commissions) are entered per payroll period."
      contentClassName="px-0 py-0"
      actions={
        canManage ? (
          <SalaryStructureDialog
            employeeId={employeeId}
            components={components.map((c) => ({ value: c.id, label: `${c.name} (${c.type === "DEDUCTION" ? "deduction" : "earning"})` }))}
            current={current ? { basicSalary: Number(current.basicSalary), items: current.items.map((i) => ({ componentId: i.componentId, amount: Number(i.amount) })) } : undefined}
          />
        ) : undefined
      }
    >
      {history.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">Effective</TableHead>
              <TableHead className="text-right">Basic</TableHead>
              <TableHead>Components</TableHead>
              <TableHead className="pr-5">Reason</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {history.map((h) => (
              <TableRow key={h.id}>
                <TableCell className="pl-5 tabular">
                  {d(h.effectiveFrom)} – {h.effectiveTo ? d(h.effectiveTo) : <StatusBadge tone="success" label="Current" />}
                </TableCell>
                <TableCell className="text-right font-medium tabular">{fmtMoney(Number(h.basicSalary))}</TableCell>
                <TableCell className="text-sm">
                  {h.items.length ? h.items.map((i) => `${i.component.name} ${fmtMoney(Number(i.amount))}`).join(" · ") : <span className="text-muted-foreground">—</span>}
                </TableCell>
                <TableCell className="pr-5 text-muted-foreground">{h.reason}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <EmptyState title="No salary structure" description="Payroll will skip this employee until a salary structure exists." />
      )}
    </Section>
  );
}

function ContactsTab({ e, canEdit, canBank, canReveal }: { e: Profile; canEdit: boolean; canBank: boolean; canReveal: boolean }) {
  const primary = e.bankAccounts.find((b) => b.isPrimary) ?? e.bankAccounts[0];
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Section title="Emergency contacts" actions={canEdit ? <EmergencyContactDialog employeeId={e.id} /> : undefined}>
        {e.emergencyContacts.length ? (
          <ul className="divide-y">
            {e.emergencyContacts.map((c) => (
              <li key={c.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="text-sm">
                  <p className="font-medium">
                    {c.name} <span className="font-normal text-muted-foreground">· {c.relationship}</span>
                  </p>
                  <p className="text-muted-foreground">
                    {c.phone}
                    {c.altPhone ? ` / ${c.altPhone}` : ""}
                  </p>
                  {c.address && <p className="text-xs text-muted-foreground">{c.address}</p>}
                </div>
                {canEdit && (
                  <div className="flex shrink-0 items-center gap-1">
                    <EmergencyContactDialog employeeId={e.id} contact={c} />
                    <DeleteContactButton id={c.id} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No emergency contacts recorded.</p>
        )}
      </Section>
      <Section title="Salary bank account" actions={canBank ? <BankAccountDialog employeeId={e.id} holder={`${e.firstName} ${e.lastName}`.toUpperCase()} /> : undefined}>
        {primary ? (
          <DescriptionList
            columns={1}
            items={[
              { label: "Bank", value: primary.bankName },
              { label: "Account no.", value: canReveal ? <RevealValue employeeId={e.id} field="bankAccount" bankAccountId={primary.id} masked={primary.accountLast4} /> : `••••${primary.accountLast4}` },
              { label: "Account holder", value: primary.accountHolder },
            ]}
          />
        ) : (
          <p className="text-sm text-muted-foreground">No bank account on file. Salary cannot be credited until one is added.</p>
        )}
      </Section>
    </div>
  );
}
