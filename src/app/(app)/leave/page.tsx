import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requirePagePermission } from "@/server/auth/current";
import { getBalances, getLeaveTransactions, myLeaveRequests } from "@/server/services/leave";
import { EmptyState, PageHeader, Section, StatusBadge } from "@/components/app/ui-kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate, fmtDateTime, fmtNum, humanize } from "@/lib/format";
import { todayISO } from "@/lib/time";
import { ApplyLeaveDialog, CancelLeaveButton } from "./forms";

export const metadata: Metadata = { title: "My Leave" };

export default async function MyLeavePage() {
  const ctx = await requirePagePermission("leave.apply");
  if (!ctx.employeeId) return <EmptyState title="Your account is not linked to an employee record" />;
  const year = Number(todayISO().slice(0, 4));
  const balances = await getBalances(ctx, ctx.employeeId, year);
  const requests = await myLeaveRequests(ctx);
  const ledger = await getLeaveTransactions(ctx, ctx.employeeId, year);
  const me = await db.employee.findUniqueOrThrow({ where: { id: ctx.employeeId }, select: { gender: true } });
  const types = await db.leaveType.findMany({ where: { isActive: true, OR: [{ genderRestriction: null }, { genderRestriction: me.gender }] }, orderBy: { sortOrder: "asc" } });
  const today = todayISO();

  return (
    <>
      <PageHeader title="My Leave" description={`Balances for ${year} and your applications.`} actions={<ApplyLeaveDialog types={types.map((t) => ({ value: t.id, label: `${t.name}${t.requiresAttachment ? " (document required)" : ""}` }))} />} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {balances.map(({ leaveType: t, balance: b }) => (
          <div key={t.id} className="rounded-xl border bg-card p-4 shadow-xs">
            <div className="flex items-center gap-2">
              <span className="size-2.5 rounded-full" style={{ background: t.color }} />
              <p className="text-sm font-medium">{t.name}</p>
            </div>
            <p className="tabular mt-2 text-3xl font-semibold">{fmtNum(b.available)}<span className="ml-1 text-sm font-normal text-muted-foreground">days available</span></p>
            <dl className="mt-3 grid grid-cols-4 gap-1 text-center text-xs">
              {[["Entitled", b.entitled], ["Carried", b.carriedForward + b.adjusted], ["Taken", b.taken], ["Pending", b.pending]].map(([l, v]) => (
                <div key={l as string} className="rounded-md bg-muted/60 py-1.5">
                  <dt className="text-muted-foreground">{l}</dt>
                  <dd className="tabular font-semibold">{fmtNum(v as number)}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>

      <Section className="mt-6" title="My applications" contentClassName="px-0 py-0">
        {requests.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Type</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead className="text-right">Days</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Approvals</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="pr-5" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {requests.map((r) => {
                const cancellable = ["PENDING_MANAGER", "PENDING_HR"].includes(r.status) || (r.status === "APPROVED" && r.startDate.toISOString().slice(0, 10) > today);
                return (
                  <TableRow key={r.id}>
                    <TableCell className="pl-5"><span className="mr-1.5 inline-block size-2 rounded-full" style={{ background: r.leaveType.color }} />{r.leaveType.name}</TableCell>
                    <TableCell className="whitespace-nowrap">{fmtDate(r.startDate)}{r.endDate.getTime() !== r.startDate.getTime() ? ` – ${fmtDate(r.endDate)}` : ""}{r.dayPortion !== "FULL" ? ` (${r.dayPortion})` : ""}</TableCell>
                    <TableCell className="tabular text-right">{fmtNum(r.days)}</TableCell>
                    <TableCell className="max-w-60">
                      <p className="truncate" title={r.reason}>{r.reason}</p>
                      {r.attachment && <Link prefetch={false} href={`/api/files/${r.attachment.id}`} className="text-xs text-primary hover:underline">Attachment</Link>}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {r.approvals.map((a) => (
                        <p key={a.id}>{humanize(a.stage)}: {humanize(a.decision)} by {a.approver.name}{a.comment ? ` — “${a.comment}”` : ""}</p>
                      ))}
                      {r.cancelReason && <p>Cancelled: {r.cancelReason}</p>}
                    </TableCell>
                    <TableCell><StatusBadge status={r.status} /></TableCell>
                    <TableCell className="pr-5 text-right">{cancellable && <CancelLeaveButton id={r.id} />}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <EmptyState title="You haven't applied for leave yet" />
        )}
      </Section>

      <Section className="mt-6" title={`Leave ledger — ${year}`} description="Every change to your balances, including allocations, deductions, reversals and adjustments." contentClassName="px-0 py-0">
        {ledger.length ? (
          <Table>
            <TableBody>
              {ledger.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="pl-5 text-sm text-muted-foreground">{fmtDateTime(t.createdAt)}</TableCell>
                  <TableCell>{t.leaveType.name}</TableCell>
                  <TableCell><StatusBadge tone={Number(t.days) < 0 ? "warning" : "success"} label={humanize(t.type)} /></TableCell>
                  <TableCell className={`tabular text-right font-medium ${Number(t.days) < 0 ? "text-red-600" : "text-emerald-700"}`}>{Number(t.days) > 0 ? "+" : ""}{fmtNum(t.days)}</TableCell>
                  <TableCell className="pr-5 text-sm text-muted-foreground">{t.note}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState title="No ledger entries yet" />
        )}
      </Section>
    </>
  );
}
