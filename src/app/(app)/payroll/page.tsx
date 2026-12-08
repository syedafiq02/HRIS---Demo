import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, Wallet } from "lucide-react";
import { db } from "@/lib/db";
import { requirePagePermission, can } from "@/server/auth/current";
import { listPeriods } from "@/server/services/payroll";
import { EmptyState, PageHeader, Section, StatCard, StatusBadge } from "@/components/app/ui-kit";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate, fmtInt, fmtMoney, fmtMonth } from "@/lib/format";
import { fromDbDate, todayISO } from "@/lib/time";
import { PayrollNav } from "./payroll-nav";
import { OpenPeriodDialog } from "./forms";

export const metadata: Metadata = { title: "Payroll" };

export default async function PayrollPage() {
  const ctx = await requirePagePermission("payroll.view");
  const [periods, unverified] = await Promise.all([listPeriods(), db.statutoryRuleVersion.count({ where: { isVerified: false, effectiveTo: null } })]);
  const today = todayISO();
  const latest = periods[0];
  const next = latest ? (latest.month === 12 ? { year: latest.year + 1, month: 1 } : { year: latest.year, month: latest.month + 1 }) : { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
  const live = (p: (typeof periods)[number]) => p.runs.find((r) => r.type === "REGULAR" && r.status !== "REVERSED");
  const pending = periods.flatMap((p) => p.runs).filter((r) => r.status === "PENDING_APPROVAL").length;
  const lastFinal = periods.map((p) => ({ p, r: live(p) })).find((x) => x.r && ["APPROVED", "PAID", "LOCKED"].includes(x.r.status));

  return (
    <>
      <PageHeader
        title="Payroll"
        description="Monthly payroll with maker-checker approval. PeopleHub calculates and records payroll; bank transfers and statutory submissions (KWSP, PERKESO, LHDN) are made outside the system."
        actions={can(ctx, "payroll.process") ? <OpenPeriodDialog year={next.year} month={next.month} /> : undefined}
      />
      <PayrollNav active="periods" />
      {unverified > 0 && (
        <Alert className="mb-4 border-amber-300 bg-amber-50 text-amber-900">
          <AlertTriangle />
          <AlertTitle>{unverified} statutory rule version(s) not yet verified</AlertTitle>
          <AlertDescription>
            Rates are seeded from public schedules but must be checked against current KWSP, PERKESO and LHDN publications before live use.{" "}
            <Link href="/payroll/statutory" className="font-medium underline">
              Review statutory rules
            </Link>
          </AlertDescription>
        </Alert>
      )}
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard label="Awaiting approval" value={fmtInt(pending)} tone={pending ? "warning" : "navy"} hint="Payroll runs pending approval" />
        <StatCard label="Last finalised payroll" value={lastFinal ? fmtMonth(lastFinal.p.year, lastFinal.p.month) : "—"} hint={lastFinal ? `Net ${fmtMoney(Number(lastFinal.r!.totalNet))}` : undefined} tone="blue" />
        <StatCard label="Employees paid" value={lastFinal ? fmtInt(lastFinal.r!.employeeCount) : "—"} hint="In the last finalised payroll" />
      </div>
      <Section title="Payroll periods" contentClassName="px-0 py-0">
        {periods.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Period</TableHead>
                <TableHead>Pay date</TableHead>
                <TableHead>Period status</TableHead>
                <TableHead>Current run</TableHead>
                <TableHead className="text-right">Employees</TableHead>
                <TableHead className="text-right">Net pay</TableHead>
                <TableHead className="pr-5 text-right">One-off items</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {periods.map((p) => {
                const r = live(p);
                return (
                  <TableRow key={p.id}>
                    <TableCell className="pl-5">
                      <Link href={`/payroll/periods/${p.id}`} className="font-medium text-primary hover:underline">
                        {fmtMonth(p.year, p.month)}
                      </Link>
                    </TableCell>
                    <TableCell className="tabular">{fmtDate(fromDbDate(p.payDate))}</TableCell>
                    <TableCell>
                      <StatusBadge status={p.status} />
                    </TableCell>
                    <TableCell>
                      {r ? (
                        <Link href={`/payroll/runs/${r.id}`} className="inline-flex items-center gap-2 hover:underline">
                          #{r.runNumber} <StatusBadge status={r.status} />
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">Not calculated</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular">{r ? fmtInt(r.employeeCount) : "—"}</TableCell>
                    <TableCell className="text-right font-medium tabular">{r ? fmtMoney(Number(r.totalNet)) : "—"}</TableCell>
                    <TableCell className="pr-5 text-right tabular">{fmtInt(p._count.variableItems)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <EmptyState icon={<Wallet />} title="No payroll periods yet" description="Open the first period to start." />
        )}
      </Section>
    </>
  );
}
