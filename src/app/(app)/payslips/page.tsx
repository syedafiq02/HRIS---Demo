import type { Metadata } from "next";
import Link from "next/link";
import { FileDown, Receipt } from "lucide-react";
import { requirePagePermission } from "@/server/auth/current";
import { myPayslips } from "@/server/services/payroll";
import { EmptyState, PageHeader, Section, StatCard, StatusBadge } from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate, fmtMoney, fmtMonth } from "@/lib/format";
import { fromDbDate, todayISO } from "@/lib/time";

export const metadata: Metadata = { title: "My Payslips" };

export default async function PayslipsPage() {
  const ctx = await requirePagePermission("payslip.view.self");
  const slips = await myPayslips(ctx);
  const year = Number(todayISO().slice(0, 4));
  const thisYear = slips.filter((s) => s.payrollItem.run.period.year === year && s.payrollItem.run.status !== "REVERSED");
  const ytdNet = thisYear.reduce((a, s) => a + Number(s.payrollItem.netPay), 0);
  const ytdGross = thisYear.reduce((a, s) => a + Number(s.payrollItem.grossEarnings), 0);
  const latest = slips[0];
  return (
    <>
      <PageHeader title="My Payslips" description="Payslips are published once payroll is approved. Your EA Form is prepared by HR after year end." />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard label="Latest net pay" value={latest ? fmtMoney(Number(latest.payrollItem.netPay)) : "—"} hint={latest ? fmtMonth(latest.payrollItem.run.period.year, latest.payrollItem.run.period.month) : undefined} tone="success" />
        <StatCard label={`Gross pay ${year} to date`} value={fmtMoney(ytdGross)} tone="blue" />
        <StatCard label={`Net pay ${year} to date`} value={fmtMoney(ytdNet)} />
      </div>
      <Section contentClassName="px-0 py-0">
        {slips.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Period</TableHead>
                <TableHead>Pay date</TableHead>
                <TableHead className="text-right">Gross</TableHead>
                <TableHead className="text-right">Deductions</TableHead>
                <TableHead className="text-right">Net pay</TableHead>
                <TableHead />
                <TableHead className="pr-5 text-right">Download</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {slips.map((s) => {
                const p = s.payrollItem.run.period;
                return (
                  <TableRow key={s.id}>
                    <TableCell className="pl-5">
                      <Link href={`/payslips/${s.payrollItem.id}`} className="font-medium text-primary hover:underline">
                        {fmtMonth(p.year, p.month)}
                      </Link>
                      <span className="block font-mono text-xs text-muted-foreground">{s.payslipNo}</span>
                    </TableCell>
                    <TableCell className="tabular">{fmtDate(fromDbDate(p.payDate))}</TableCell>
                    <TableCell className="text-right tabular">{fmtMoney(Number(s.payrollItem.grossEarnings))}</TableCell>
                    <TableCell className="text-right tabular">{fmtMoney(Number(s.payrollItem.totalDeductions))}</TableCell>
                    <TableCell className="text-right font-medium tabular">{fmtMoney(Number(s.payrollItem.netPay))}</TableCell>
                    <TableCell>{s.payrollItem.run.status === "REVERSED" ? <StatusBadge status="REVERSED" label="Reversed" /> : !s.firstViewedAt ? <StatusBadge tone="info" label="New" /> : null}</TableCell>
                    <TableCell className="pr-5 text-right">
                      <Button asChild variant="ghost" size="xs">
                        <a href={`/api/payslips/${s.payrollItem.id}/pdf`}>
                          <FileDown /> PDF
                        </a>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <EmptyState icon={<Receipt />} title="No payslips yet" description="Your first payslip appears here after payroll is approved." />
        )}
      </Section>
    </>
  );
}
