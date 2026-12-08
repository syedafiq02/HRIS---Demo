import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/server/auth/current";
import { myApprovals } from "@/server/services/approvals";
import { PageHeader, Section, EmptyState, StatusBadge } from "@/components/app/ui-kit";
import { DecisionButtons } from "@/components/app/decision-buttons";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate, fmtDateTime, fmtMinutes, fmtNum, fmtTime } from "@/lib/format";

export const metadata: Metadata = { title: "Approvals" };

export default async function ApprovalsPage() {
  const ctx = await requirePagePermission("leave.approve.team", "leave.approve.hr", "overtime.approve.team", "overtime.approve.all", "attendance.correction.review.team", "attendance.correction.review.all");
  const { leave, overtime, corrections } = await myApprovals(ctx);
  const total = leave.length + overtime.length + corrections.length;
  return (
    <>
      <PageHeader title="Approvals" description={total ? `${total} request(s) are waiting for your decision.` : "Nothing is waiting for you. Nice work."} />
      <div className="space-y-6">
        <Section title={`Leave applications (${leave.length})`} description="Manager approval first, then HR final approval. Balances are deducted only at final approval." contentClassName="px-0 py-0">
          {leave.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Employee</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Dates</TableHead>
                  <TableHead className="text-right">Days</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead className="pr-5 text-right">Decision</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {leave.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="pl-5">
                      <Link href={`/employees/${l.employee.id}`} className="font-medium hover:underline">{l.employee.firstName} {l.employee.lastName}</Link>
                      <p className="text-xs text-muted-foreground">{l.employee.department?.name}</p>
                    </TableCell>
                    <TableCell><span className="mr-1.5 inline-block size-2 rounded-full" style={{ background: l.leaveType.color }} />{l.leaveType.name}</TableCell>
                    <TableCell className="whitespace-nowrap">{fmtDate(l.startDate)}{l.endDate.getTime() !== l.startDate.getTime() ? ` – ${fmtDate(l.endDate)}` : ""}{l.dayPortion !== "FULL" && <span className="text-muted-foreground"> ({l.dayPortion})</span>}</TableCell>
                    <TableCell className="tabular text-right">{fmtNum(l.days)}</TableCell>
                    <TableCell className="max-w-56">
                      <p className="truncate text-sm" title={l.reason}>{l.reason}</p>
                      {l.attachment && <Link href={`/api/files/${l.attachment.id}`} className="text-xs text-primary hover:underline" prefetch={false}>View attachment</Link>}
                      {l.approvals.length > 0 && <p className="text-xs text-muted-foreground">Manager: {l.approvals[0].approver.name}</p>}
                    </TableCell>
                    <TableCell><StatusBadge status={l.status} /></TableCell>
                    <TableCell className="pr-5"><DecisionButtons kind="leave" id={l.id} subject={`${l.employee.firstName}'s ${l.leaveType.name.toLowerCase()}`} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <EmptyState title="No leave applications awaiting you" />
          )}
        </Section>

        <Section title={`Overtime claims (${overtime.length})`} description="Claims cannot exceed the overtime recorded by the clock. Approved overtime is paid in the next payroll run." contentClassName="px-0 py-0">
          {overtime.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Employee</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Rate</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead className="pr-5 text-right">Decision</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {overtime.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell className="pl-5 font-medium">{o.employee.firstName} {o.employee.lastName}</TableCell>
                    <TableCell>{fmtDate(o.workDate)}</TableCell>
                    <TableCell className="tabular">{fmtMinutes(o.minutes)}</TableCell>
                    <TableCell className="tabular">{Number(o.rateMultiplier)}× <span className="text-xs text-muted-foreground">({o.dayType.replace("_", " ").toLowerCase()})</span></TableCell>
                    <TableCell className="max-w-64 truncate" title={o.reason}>{o.reason}</TableCell>
                    <TableCell><StatusBadge status={o.status} /></TableCell>
                    <TableCell className="pr-5"><DecisionButtons kind="overtime" id={o.id} subject={`${o.employee.firstName}'s overtime`} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <EmptyState title="No overtime claims awaiting you" />
          )}
        </Section>

        <Section title={`Attendance corrections (${corrections.length})`} description="Approving replaces the recorded times; the original values are kept in the correction history." contentClassName="px-0 py-0">
          {corrections.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Employee</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Recorded</TableHead>
                  <TableHead>Requested</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Submitted</TableHead>
                  <TableHead className="pr-5 text-right">Decision</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {corrections.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="pl-5 font-medium">{c.employee.firstName} {c.employee.lastName}</TableCell>
                    <TableCell>{fmtDate(c.workDate)}</TableCell>
                    <TableCell className="tabular text-muted-foreground">{fmtTime(c.previousClockIn)} – {fmtTime(c.previousClockOut)}</TableCell>
                    <TableCell className="tabular font-medium">{c.requestedClockIn ? fmtTime(c.requestedClockIn) : "(unchanged)"} – {c.requestedClockOut ? fmtTime(c.requestedClockOut) : "(unchanged)"}</TableCell>
                    <TableCell className="max-w-64 truncate" title={c.reason}>{c.reason}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{fmtDateTime(c.createdAt)}</TableCell>
                    <TableCell className="pr-5"><DecisionButtons kind="correction" id={c.id} subject={`${c.employee.firstName}'s correction`} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <EmptyState title="No corrections awaiting you" />
          )}
        </Section>
      </div>
    </>
  );
}
