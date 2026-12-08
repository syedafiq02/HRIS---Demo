import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, Download } from "lucide-react";
import { requirePagePermission, can } from "@/server/auth/current";
import { assertUuidParam, loadOr404 } from "@/server/page";
import { getRun } from "@/server/services/payroll";
import { DescriptionList, PageHeader, Section, StatCard, StatusBadge } from "@/components/app/ui-kit";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDateTime, fmtInt, fmtMoney, fmtMonth, humanize } from "@/lib/format";
import { RunWorkflow } from "../../forms";

export const metadata: Metadata = { title: "Payroll run" };

type Snap = { employeeNo: string; name: string; department: string | null; bank: string | null };
type Calc = { warnings?: string[]; reason?: string };

export default async function RunPage({ params }: PageProps<"/payroll/runs/[id]">) {
  const id = assertUuidParam((await params).id);
  const ctx = await requirePagePermission("payroll.view");
  const { run, people } = await loadOr404(getRun(ctx, id));
  const n = (v: { toString(): string }) => Number(v);
  const sum = (k: "employeeEpf" | "employeeSocso" | "employeeEis" | "pcb" | "employerEpf" | "employerSocso" | "employerEis" | "grossEarnings" | "netPay" | "totalDeductions") => run.items.reduce((a, i) => a + n(i[k]), 0);
  const warnings = run.items.flatMap((i) => ((i.calculation as Calc).warnings ?? []).filter((w) => !w.startsWith("Statutory version")).map((w) => `${(i.snapshot as Snap).name}: ${w}`));
  const unverified = run.items.some((i) => ((i.calculation as Calc).warnings ?? []).some((w) => w.startsWith("Statutory version")));
  const isPreparer = run.submittedById === ctx.userId || run.calculatedById === ctx.userId;
  const final = ["APPROVED", "PAID", "LOCKED"].includes(run.status);

  return (
    <>
      <PageHeader
        title={`Payroll ${fmtMonth(run.period.year, run.period.month)} — run #${run.runNumber}`}
        back={{ href: `/payroll/periods/${run.periodId}`, label: fmtMonth(run.period.year, run.period.month) }}
        description={
          <span className="flex items-center gap-2">
            {humanize(run.type)} run <StatusBadge status={run.status} />
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {final && can(ctx, "reports.payroll") && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/reports/statutory?periodId=${run.periodId}`}>
                  <Download /> Contribution report
                </Link>
              </Button>
            )}
            <RunWorkflow id={run.id} status={run.status} canProcess={can(ctx, "payroll.process") && run.type === "REGULAR"} canApprove={can(ctx, "payroll.approve") && run.type === "REGULAR"} isPreparer={isPreparer} />
          </div>
        }
      />
      {run.status === "PENDING_APPROVAL" && isPreparer && can(ctx, "payroll.approve") && (
        <Alert className="mb-4">
          <AlertTitle>Segregation of duties</AlertTitle>
          <AlertDescription>You prepared or submitted this payroll, so another approver must approve it.</AlertDescription>
        </Alert>
      )}
      {unverified && (
        <Alert className="mb-4 border-amber-300 bg-amber-50 text-amber-900">
          <AlertTriangle />
          <AlertTitle>Calculated with unverified statutory rates</AlertTitle>
          <AlertDescription>Verify EPF, SOCSO, EIS and PCB parameters against official publications before relying on these figures.</AlertDescription>
        </Alert>
      )}
      {run.notes && (
        <Alert className="mb-4">
          <AlertDescription>{run.notes}</AlertDescription>
        </Alert>
      )}
      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Employees" value={fmtInt(run.employeeCount)} />
        <StatCard label="Gross pay" value={fmtMoney(n(run.totalGross))} tone="blue" />
        <StatCard label="Net pay" value={fmtMoney(n(run.totalNet))} tone="success" />
        <StatCard label="Employer cost" value={fmtMoney(n(run.totalEmployerCost))} hint="Gross + employer EPF, SOCSO, EIS" />
      </div>
      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Section title="Statutory totals" className="lg:col-span-2">
          <DescriptionList
            columns={3}
            items={[
              { label: "EPF (employee)", value: fmtMoney(sum("employeeEpf")) },
              { label: "EPF (employer)", value: fmtMoney(sum("employerEpf")) },
              { label: "EPF total to KWSP", value: <strong>{fmtMoney(sum("employeeEpf") + sum("employerEpf"))}</strong> },
              { label: "SOCSO (employee)", value: fmtMoney(sum("employeeSocso")) },
              { label: "SOCSO (employer)", value: fmtMoney(sum("employerSocso")) },
              { label: "EIS (employee + employer)", value: fmtMoney(sum("employeeEis") + sum("employerEis")) },
              { label: "PCB to LHDN", value: <strong>{fmtMoney(sum("pcb"))}</strong> },
            ]}
          />
        </Section>
        <Section title="Audit trail">
          <DescriptionList
            columns={1}
            items={[
              { label: "Calculated", value: run.calculatedAt ? `${fmtDateTime(run.calculatedAt)}${people.calculatedBy ? ` · ${people.calculatedBy}` : ""}` : "—" },
              { label: "Submitted", value: run.submittedAt ? `${fmtDateTime(run.submittedAt)}${people.submittedBy ? ` · ${people.submittedBy}` : ""}` : "—" },
              { label: "Approved", value: run.approvedAt ? `${fmtDateTime(run.approvedAt)}${people.approvedBy ? ` · ${people.approvedBy}` : ""}` : "—" },
              ...(run.paidAt ? [{ label: "Paid", value: fmtDateTime(run.paidAt) }] : []),
              ...(run.lockedAt ? [{ label: "Locked", value: fmtDateTime(run.lockedAt) }] : []),
              ...(run.reversalOf ? [{ label: "Reverses", value: <Link className="text-primary hover:underline" href={`/payroll/runs/${run.reversalOf.id}`}>Run #{run.reversalOf.runNumber}</Link> }] : []),
              ...(run.reversedBy ? [{ label: "Reversed by", value: <Link className="text-primary hover:underline" href={`/payroll/runs/${run.reversedBy.id}`}>Run #{run.reversedBy.runNumber}</Link> }] : []),
            ]}
          />
        </Section>
      </div>
      {warnings.length > 0 && (
        <Section title={`Calculation notes (${warnings.length})`} className="mb-4">
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {warnings.slice(0, 30).map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Employees" contentClassName="px-0 py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">Employee</TableHead>
              <TableHead className="text-right">Basic</TableHead>
              <TableHead className="text-right">Gross</TableHead>
              <TableHead className="text-right">EPF</TableHead>
              <TableHead className="text-right">SOCSO</TableHead>
              <TableHead className="text-right">EIS</TableHead>
              <TableHead className="text-right">PCB</TableHead>
              <TableHead className="text-right">Deductions</TableHead>
              <TableHead className="pr-5 text-right">Net pay</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {run.items.map((i) => {
              const s = i.snapshot as Snap;
              return (
                <TableRow key={i.id}>
                  <TableCell className="pl-5">
                    <Link href={`/payslips/${i.id}`} className="font-medium hover:underline">
                      {s.name}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {s.employeeNo} · {s.department ?? "—"}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular">{fmtMoney(n(i.basicSalary))}</TableCell>
                  <TableCell className="text-right tabular">{fmtMoney(n(i.grossEarnings))}</TableCell>
                  <TableCell className="text-right tabular">{fmtMoney(n(i.employeeEpf))}</TableCell>
                  <TableCell className="text-right tabular">{fmtMoney(n(i.employeeSocso))}</TableCell>
                  <TableCell className="text-right tabular">{fmtMoney(n(i.employeeEis))}</TableCell>
                  <TableCell className="text-right tabular">{fmtMoney(n(i.pcb))}</TableCell>
                  <TableCell className="text-right tabular">{fmtMoney(n(i.totalDeductions))}</TableCell>
                  <TableCell className="pr-5 text-right font-medium tabular">{fmtMoney(n(i.netPay))}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="pl-5 font-semibold">Total</TableCell>
              <TableCell />
              <TableCell className="text-right font-semibold tabular">{fmtMoney(sum("grossEarnings"))}</TableCell>
              <TableCell className="text-right tabular">{fmtMoney(sum("employeeEpf"))}</TableCell>
              <TableCell className="text-right tabular">{fmtMoney(sum("employeeSocso"))}</TableCell>
              <TableCell className="text-right tabular">{fmtMoney(sum("employeeEis"))}</TableCell>
              <TableCell className="text-right tabular">{fmtMoney(sum("pcb"))}</TableCell>
              <TableCell className="text-right tabular">{fmtMoney(sum("totalDeductions"))}</TableCell>
              <TableCell className="pr-5 text-right font-semibold tabular">{fmtMoney(sum("netPay"))}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </Section>
    </>
  );
}
