import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requirePagePermission, can } from "@/server/auth/current";
import { assertUuidParam } from "@/server/page";
import { orgOptions } from "@/server/services/organization";
import { DescriptionList, EmptyState, PageHeader, Section, StatusBadge } from "@/components/app/ui-kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate, fmtDateTime, fmtInt, fmtMoney, fmtMonth, humanize } from "@/lib/format";
import { fromDbDate } from "@/lib/time";
import { notFound } from "next/navigation";
import { CalculateRunButton, DeleteVariableItem, VariableItemDialog } from "../../forms";

export const metadata: Metadata = { title: "Payroll period" };

export default async function PeriodPage({ params }: PageProps<"/payroll/periods/[id]">) {
  const id = assertUuidParam((await params).id);
  const ctx = await requirePagePermission("payroll.view");
  const period = await db.payrollPeriod.findUnique({
    where: { id },
    include: {
      runs: { orderBy: { runNumber: "asc" } },
      variableItems: { orderBy: { createdAt: "asc" }, include: { component: { select: { code: true, name: true, type: true } } } },
    },
  });
  if (!period) notFound();
  const empIds = [...new Set(period.variableItems.map((v) => v.employeeId))];
  const emps = await db.employee.findMany({ where: { id: { in: empIds } }, select: { id: true, employeeNo: true, firstName: true, lastName: true } });
  const empName = (eid: string) => {
    const e = emps.find((x) => x.id === eid);
    return e ? `${e.firstName} ${e.lastName} (${e.employeeNo})` : "—";
  };
  const live = period.runs.find((r) => r.type === "REGULAR" && r.status !== "REVERSED");
  const canProcess = can(ctx, "payroll.process");
  const editable = canProcess && period.status === "OPEN" && (!live || live.status === "DRAFT");
  const [org, components] = editable
    ? await Promise.all([orgOptions(), db.salaryComponent.findMany({ where: { isActive: true, category: { notIn: ["BASIC", "OVERTIME", "UNPAID_LEAVE"] } }, orderBy: { code: "asc" } })])
    : [null, []];

  return (
    <>
      <PageHeader
        title={`Payroll — ${fmtMonth(period.year, period.month)}`}
        back={{ href: "/payroll", label: "Payroll" }}
        description={<StatusBadge status={period.status} />}
        actions={canProcess && period.status === "OPEN" && !live ? <CalculateRunButton periodId={period.id} /> : undefined}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Period">
          <DescriptionList
            columns={1}
            items={[
              { label: "Covers", value: `${fmtDate(fromDbDate(period.startDate))} – ${fmtDate(fromDbDate(period.endDate))}` },
              { label: "Pay date", value: fmtDate(fromDbDate(period.payDate)) },
              { label: "Status", value: <StatusBadge status={period.status} /> },
            ]}
          />
        </Section>
        <Section title="Runs" className="lg:col-span-2" contentClassName="px-0 py-0">
          {period.runs.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Run</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Employees</TableHead>
                  <TableHead className="text-right">Net pay</TableHead>
                  <TableHead className="pr-5">Calculated</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {period.runs.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="pl-5">
                      <Link href={`/payroll/runs/${r.id}`} className="font-medium text-primary hover:underline">
                        #{r.runNumber}
                      </Link>
                    </TableCell>
                    <TableCell>{humanize(r.type)}</TableCell>
                    <TableCell>
                      <StatusBadge status={r.status} />
                    </TableCell>
                    <TableCell className="text-right tabular">{fmtInt(r.employeeCount)}</TableCell>
                    <TableCell className="text-right tabular">{fmtMoney(Number(r.totalNet))}</TableCell>
                    <TableCell className="pr-5 text-muted-foreground">{r.calculatedAt ? fmtDateTime(r.calculatedAt) : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <EmptyState title="No runs yet" description={canProcess ? "Add one-off items first, then calculate payroll." : undefined} />
          )}
        </Section>
      </div>
      <Section
        className="mt-4"
        title="One-off items"
        description={editable ? "Included the next time payroll is calculated. Recalculate a draft run after changing them." : "Locked: the run has been submitted or the period is closed."}
        contentClassName="px-0 py-0"
        actions={editable && org ? <VariableItemDialog periodId={period.id} employees={org.employees} components={components.map((c) => ({ value: c.id, label: `${c.name} (${c.code})` }))} /> : undefined}
      >
        {period.variableItems.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Employee</TableHead>
                <TableHead>Component</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Note</TableHead>
                <TableHead className="pr-5 text-right" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {period.variableItems.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="pl-5">{empName(v.employeeId)}</TableCell>
                  <TableCell>
                    {v.component.name} <span className="text-xs text-muted-foreground">{v.component.type === "DEDUCTION" ? "deduction" : "earning"}</span>
                  </TableCell>
                  <TableCell className="text-right tabular">{fmtMoney(Number(v.amount))}</TableCell>
                  <TableCell className="text-muted-foreground">{v.note ?? ""}</TableCell>
                  <TableCell className="pr-5 text-right">{editable && <DeleteVariableItem id={v.id} />}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState title="No one-off items for this period" />
        )}
      </Section>
    </>
  );
}
