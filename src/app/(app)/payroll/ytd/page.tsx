import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission, can } from "@/server/auth/current";
import { listYtdOpenings } from "@/server/services/payroll";
import { orgOptions } from "@/server/services/organization";
import { EmptyState, PageHeader, Section } from "@/components/app/ui-kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtMoney, humanize } from "@/lib/format";
import { todayISO } from "@/lib/time";
import { PayrollNav } from "../payroll-nav";
import { DeleteYtdOpening, YtdOpeningDialog } from "../forms";

export const metadata: Metadata = { title: "YTD opening balances" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default async function YtdPage({ searchParams }: PageProps<"/payroll/ytd">) {
  const ctx = await requirePagePermission("payroll.view");
  const raw = Number((await searchParams).year);
  const year = Number.isInteger(raw) && raw >= 2000 && raw <= 2100 ? raw : Number(todayISO().slice(0, 4));
  const rows = await listYtdOpenings(ctx, year);
  const canEdit = can(ctx, "payroll.process");
  const org = canEdit ? await orgOptions() : null;
  return (
    <>
      <PageHeader
        title="Payroll"
        description="Year-to-date figures paid outside PeopleHub. PCB for later months uses them as the prior remuneration (Y, K) and prior PCB (X) under the LHDN computerised method."
        actions={org ? <YtdOpeningDialog employees={org.employees} year={year} /> : undefined}
      />
      <PayrollNav active="ytd" />
      <Section
        title={`Opening balances — ${year}`}
        contentClassName="px-0 py-0"
        actions={
          <div className="flex gap-3 text-sm">
            <Link className="text-primary hover:underline" href={`/payroll/ytd?year=${year - 1}`}>← {year - 1}</Link>
            <Link className="text-primary hover:underline" href={`/payroll/ytd?year=${year + 1}`}>{year + 1} →</Link>
          </div>
        }
      >
        {rows.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Employee</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Covers</TableHead>
                <TableHead className="text-right">Normal rem.</TableHead>
                <TableHead className="text-right">Additional rem.</TableHead>
                <TableHead className="text-right">EPF (EE)</TableHead>
                <TableHead className="text-right">PCB</TableHead>
                <TableHead className="text-right">Zakat</TableHead>
                <TableHead className="pr-5 text-right" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="pl-5">
                    <span className="font-medium">{r.employee.firstName} {r.employee.lastName}</span>
                    <span className="block text-xs text-muted-foreground">{r.employee.employeeNo}{r.note ? ` · ${r.note}` : ""}</span>
                  </TableCell>
                  <TableCell>{humanize(r.source)}</TableCell>
                  <TableCell>Jan–{MONTHS[r.throughMonth - 1]}</TableCell>
                  <TableCell className="text-right tabular">{fmtMoney(Number(r.normalRemuneration))}</TableCell>
                  <TableCell className="text-right tabular">{fmtMoney(Number(r.additionalRemuneration))}</TableCell>
                  <TableCell className="text-right tabular">{fmtMoney(Number(r.epfEmployee))}</TableCell>
                  <TableCell className="text-right tabular">{fmtMoney(Number(r.pcb))}</TableCell>
                  <TableCell className="text-right tabular">{fmtMoney(Number(r.zakat))}</TableCell>
                  <TableCell className="pr-5 text-right">{canEdit && <DeleteYtdOpening id={r.id} />}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState title="No opening balances for this year" description="Needed for employees who joined mid-year (TP3) or when PeopleHub went live after January." />
        )}
      </Section>
    </>
  );
}
