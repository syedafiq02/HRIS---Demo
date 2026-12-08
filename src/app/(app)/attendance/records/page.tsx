import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission, can } from "@/server/auth/current";
import { attendanceSummary, listAttendance } from "@/server/services/attendance";
import { orgOptions } from "@/server/services/organization";
import { EmptyState, FilterBar, FilterField, NativeInput, NativeSelect, PageHeader, Pager, Section, StatCard, StatusBadge } from "@/components/app/ui-kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate, fmtMinutes, fmtTime, humanize } from "@/lib/format";
import { flat, sp, spDate, spEnum, spPage, spUuid } from "@/lib/search-params";
import { todayISO } from "@/lib/time";
import { HrAdjustDialog } from "../forms";

export const metadata: Metadata = { title: "Attendance Records" };
const STATUSES = ["PRESENT", "LATE", "HALF_DAY", "ABSENT", "ON_LEAVE", "PENDING_CORRECTION", "HOLIDAY", "REST_DAY"] as const;

export default async function AttendanceRecordsPage({ searchParams }: PageProps<"/attendance/records">) {
  const ctx = await requirePagePermission("attendance.view.team", "attendance.view.all");
  const params = await searchParams;
  const from = spDate(params, "from") ?? todayISO();
  const to = spDate(params, "to") ?? from;
  const page = spPage(params);
  const filters = { from, to: to < from ? from : to, departmentId: spUuid(params, "departmentId"), status: spEnum(params, "status", STATUSES), q: sp(params, "q"), page, pageSize: 25 };
  const [list, summary, org] = [await listAttendance(ctx, filters), await attendanceSummary(ctx, from), await orgOptions()];
  const canAdjust = can(ctx, "attendance.manage");

  return (
    <>
      <PageHeader
        title="Attendance"
        description={can(ctx, "attendance.view.all") ? "Company-wide attendance records." : "Attendance for your team."}
        actions={canAdjust ? <HrAdjustDialog employees={org.employees.filter((e) => e.value !== ctx.employeeId)} defaultDate={from} /> : undefined}
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label={`Headcount`} value={summary.headcount} hint={fmtDate(from)} />
        <StatCard label="Present" value={summary.present} tone="success" />
        <StatCard label="Late" value={summary.late} tone="warning" />
        <StatCard label="On leave" value={summary.onLeave} tone="blue" />
        <StatCard label="Absent" value={summary.absent} tone="danger" hint={summary.pendingCorrection ? `${summary.pendingCorrection} pending correction` : undefined} />
      </div>
      <Section contentClassName="px-0 py-0">
        <FilterBar action="/attendance/records" resetHref="/attendance/records">
          <FilterField label="From"><NativeInput type="date" name="from" defaultValue={from} /></FilterField>
          <FilterField label="To"><NativeInput type="date" name="to" defaultValue={filters.to} /></FilterField>
          <FilterField label="Department"><NativeSelect name="departmentId" defaultValue={filters.departmentId} options={org.departments} /></FilterField>
          <FilterField label="Status"><NativeSelect name="status" defaultValue={filters.status} options={STATUSES.map((s) => ({ value: s, label: humanize(s) }))} /></FilterField>
          <FilterField label="Search"><NativeInput name="q" defaultValue={filters.q} placeholder="Name or employee no." /></FilterField>
        </FilterBar>
        {list.rows.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Date</TableHead>
                <TableHead>Employee</TableHead>
                <TableHead>Shift</TableHead>
                <TableHead>In</TableHead>
                <TableHead>Out</TableHead>
                <TableHead>Mode</TableHead>
                <TableHead>Worked</TableHead>
                <TableHead>Late</TableHead>
                <TableHead>OT</TableHead>
                <TableHead className="pr-5">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="pl-5 whitespace-nowrap">{fmtDate(r.workDate)}</TableCell>
                  <TableCell>
                    <Link href={`/employees/${r.employee.id}`} className="font-medium hover:underline">{r.employee.firstName} {r.employee.lastName}</Link>
                    <p className="text-xs text-muted-foreground">{r.employee.employeeNo} · {r.employee.department?.name}</p>
                  </TableCell>
                  <TableCell className="text-sm">{r.shift?.name ?? "—"}</TableCell>
                  <TableCell className="tabular">{fmtTime(r.clockInAt)}{r.clockInSource === "HR_ADJUSTMENT" && <span title="Adjusted" className="ml-1 text-amber-600">*</span>}</TableCell>
                  <TableCell className="tabular">{fmtTime(r.clockOutAt)}</TableCell>
                  <TableCell className="text-sm">{r.workMode ? humanize(r.workMode) : "—"}</TableCell>
                  <TableCell className="tabular">{r.workedMinutes ? fmtMinutes(r.workedMinutes) : "—"}</TableCell>
                  <TableCell className="tabular">{r.lateMinutes ? `${r.lateMinutes}m` : "—"}</TableCell>
                  <TableCell className="tabular">{r.overtimeMinutes ? fmtMinutes(r.overtimeMinutes) : "—"}</TableCell>
                  <TableCell className="pr-5"><StatusBadge status={r.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState title="No attendance records match these filters" description="Records are created when employees clock in, when leave is approved, or when a day is finalised." />
        )}
        <Pager page={page} pageSize={25} total={list.total} basePath="/attendance/records" query={flat(params)} />
      </Section>
      <p className="mt-2 text-xs text-muted-foreground">* Times adjusted by HR or through an approved correction (see audit log for before/after values).</p>
    </>
  );
}
