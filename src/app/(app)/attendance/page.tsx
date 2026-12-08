import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { db } from "@/lib/db";
import { requirePagePermission } from "@/server/auth/current";
import { getMonthlyTimesheet, getTodayStatus } from "@/server/services/attendance";
import { getSetting } from "@/server/services/settings";
import { ClockCard } from "@/components/app/clock-card";
import { EmptyState, PageHeader, Section, StatCard, StatusBadge } from "@/components/app/ui-kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate, fmtMinutes, fmtMonth, fmtTime } from "@/lib/format";
import { isoWeekday, todayISO } from "@/lib/time";
import { CancelOvertimeButton, CorrectionDialog, OvertimeDialog } from "./forms";

export const metadata: Metadata = { title: "My Attendance" };
const WD = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function parseMonth(v: unknown): { year: number; month: number } {
  const t = todayISO();
  const m = typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : t.slice(0, 7);
  return { year: Number(m.slice(0, 4)), month: Number(m.slice(5, 7)) };
}
const shift = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1 + d, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
};

export default async function MyAttendancePage({ searchParams }: PageProps<"/attendance">) {
  const ctx = await requirePagePermission("attendance.clock");
  if (!ctx.employeeId) return <EmptyState title="Your account is not linked to an employee record" description="Attendance is only available to employees." />;
  const { year, month } = parseMonth((await searchParams).month);
  const today = await getTodayStatus(ctx);
  const sheet = await getMonthlyTimesheet(ctx, ctx.employeeId, year, month);
  const settings = await getSetting("attendance");
  const corrections = await db.attendanceAdjustment.findMany({ where: { employeeId: ctx.employeeId, type: "CORRECTION_REQUEST" }, orderBy: { createdAt: "desc" }, take: 10 });
  const overtime = await db.overtimeRecord.findMany({ where: { employeeId: ctx.employeeId }, orderBy: { workDate: "desc" }, take: 10 });
  const t = todayISO();

  return (
    <>
      <PageHeader title="My Attendance" description="Clock in and out, review your timesheet, and request corrections or overtime." actions={<><CorrectionDialog /><OvertimeDialog /></>} />
      <div className="grid gap-6 xl:grid-cols-3">
        <ClockCard
          today={today!.today}
          shift={{ name: today!.plan.shiftName, start: today!.plan.start, end: today!.plan.end, isHoliday: today!.plan.isHoliday, holidayName: today!.plan.holidayName }}
          clockInAt={today!.record?.clockInAt?.toISOString() ?? null}
          clockOutAt={today!.record?.clockOutAt?.toISOString() ?? null}
          status={today!.record?.status ?? null}
          allowRemote={settings.allowRemoteClockIn}
          openPrevious={!!today!.openPrev}
        />
        <div className="grid grid-cols-2 gap-4 xl:col-span-2 xl:grid-cols-3">
          <StatCard label="Days present" value={sheet.totals.presentDays} hint={fmtMonth(year, month)} />
          <StatCard label="Hours worked" value={fmtMinutes(sheet.totals.workedMinutes)} tone="blue" />
          <StatCard label="Overtime recorded" value={fmtMinutes(sheet.totals.overtimeMinutes)} tone="success" />
          <StatCard label="Late days" value={sheet.totals.lateDays} tone="warning" />
          <StatCard label="Absent days" value={sheet.totals.absentDays} tone="danger" />
          <StatCard label="Pending requests" value={corrections.filter((c) => c.status === "PENDING").length + overtime.filter((o) => o.status.startsWith("PENDING")).length} hint="Corrections & overtime" />
        </div>
      </div>

      <Section
        className="mt-6"
        title={`Timesheet — ${fmtMonth(year, month)}`}
        contentClassName="px-0 py-0"
        actions={
          <div className="flex items-center gap-1">
            <Link aria-label="Previous month" href={`/attendance?month=${shift(year, month, -1)}`} className="inline-flex size-8 items-center justify-center rounded-lg border hover:bg-muted"><ChevronLeft className="size-4" /></Link>
            <Link aria-label="Next month" href={`/attendance?month=${shift(year, month, 1)}`} className="inline-flex size-8 items-center justify-center rounded-lg border hover:bg-muted"><ChevronRight className="size-4" /></Link>
          </div>
        }
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">Date</TableHead>
              <TableHead>Shift</TableHead>
              <TableHead>In</TableHead>
              <TableHead>Out</TableHead>
              <TableHead>Worked</TableHead>
              <TableHead>Late</TableHead>
              <TableHead>Overtime</TableHead>
              <TableHead className="pr-5">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sheet.days.map(({ date, plan, record, leave }) => {
              const future = date > t;
              const rest = plan.isRestDay || plan.isHoliday;
              return (
                <TableRow key={date} className={rest ? "bg-muted/40 text-muted-foreground" : undefined}>
                  <TableCell className="pl-5 whitespace-nowrap">
                    <span className="inline-block w-9 text-muted-foreground">{WD[isoWeekday(date)]}</span>
                    {fmtDate(date)}
                  </TableCell>
                  <TableCell className="text-sm">{plan.isHoliday ? plan.holidayName : plan.shiftName ?? "Rest day"}</TableCell>
                  <TableCell className="tabular">{fmtTime(record?.clockInAt)}</TableCell>
                  <TableCell className="tabular">{fmtTime(record?.clockOutAt)}</TableCell>
                  <TableCell className="tabular">{record?.workedMinutes ? fmtMinutes(record.workedMinutes) : "—"}</TableCell>
                  <TableCell className="tabular">{record?.lateMinutes ? `${record.lateMinutes}m` : "—"}</TableCell>
                  <TableCell className="tabular">{record?.overtimeMinutes ? fmtMinutes(record.overtimeMinutes) : "—"}</TableCell>
                  <TableCell className="pr-5">
                    {record ? <StatusBadge status={record.status} /> : leave ? <StatusBadge tone="info" label={leave} /> : rest || future || date === t ? null : <StatusBadge tone="neutral" label="No record" />}
                    {record && leave && record.status !== "ON_LEAVE" && <span className="ml-1 text-xs text-muted-foreground">{leave}</span>}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Section>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Section title="My correction requests" contentClassName="px-0 py-0">
          {corrections.length ? (
            <Table>
              <TableBody>
                {corrections.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="pl-5">{fmtDate(c.workDate)}</TableCell>
                    <TableCell className="tabular text-sm">{c.requestedClockIn ? fmtTime(c.requestedClockIn) : "—"} – {c.requestedClockOut ? fmtTime(c.requestedClockOut) : "—"}</TableCell>
                    <TableCell className="max-w-48 truncate text-sm text-muted-foreground" title={c.reviewNote ?? c.reason}>{c.reviewNote ?? c.reason}</TableCell>
                    <TableCell className="pr-5 text-right"><StatusBadge status={c.status} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <EmptyState title="No correction requests" />
          )}
        </Section>
        <Section title="My overtime claims" contentClassName="px-0 py-0">
          {overtime.length ? (
            <Table>
              <TableBody>
                {overtime.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell className="pl-5">{fmtDate(o.workDate)}</TableCell>
                    <TableCell className="tabular">{fmtMinutes(o.minutes)} @ {Number(o.rateMultiplier)}×</TableCell>
                    <TableCell><StatusBadge status={o.status} /></TableCell>
                    <TableCell className="pr-5 text-right">{["PENDING_MANAGER", "PENDING_HR"].includes(o.status) && <CancelOvertimeButton id={o.id} />}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <EmptyState title="No overtime claims" />
          )}
        </Section>
      </div>
    </>
  );
}
