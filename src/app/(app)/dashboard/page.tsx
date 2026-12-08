import type { Metadata } from "next";
import Link from "next/link";
import { AlarmClock, Banknote, Briefcase, CalendarClock, GraduationCap, KeyRound, Lock, ShieldAlert, Timer, UserPlus, Users, UserMinus } from "lucide-react";
import { requirePagePermission, can, canAny } from "@/server/auth/current";
import { adminOverview, attendanceTrend, employeeOverview, headcountByDepartment, hrKpis, defaultRange, leaveByType, managerOverview, payrollTrend } from "@/server/services/analytics";
import { getTodayStatus } from "@/server/services/attendance";
import { getSetting } from "@/server/services/settings";
import { listAnnouncements } from "@/server/services/admin";
import { pendingApprovalCount } from "@/server/services/approvals";
import { PageHeader, Section, StatCard, StatusBadge, EmptyState } from "@/components/app/ui-kit";
import { ClockCard } from "@/components/app/clock-card";
import { AttendanceTrendChart, HeadcountChart, LeaveByTypeChart, PayrollTrendChart } from "@/components/app/charts";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate, fmtDateTime, fmtMoney, fmtMonth, fmtNum, fmtTime, humanize, relativeTime } from "@/lib/format";
import { todayISO } from "@/lib/time";

export const metadata: Metadata = { title: "Dashboard" };

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Kuala_Lumpur" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export default async function DashboardPage() {
  const ctx = await requirePagePermission("dashboard.view");
  const isHr = can(ctx, "employee.view.all");
  const isManager = !isHr && canAny(ctx, "leave.approve.team", "employee.view.team");
  const isAdmin = can(ctx, "user.manage");
  const year = Number(todayISO().slice(0, 4));

  const self = can(ctx, "attendance.clock") ? await employeeOverview(ctx) : null;
  const today = self ? await getTodayStatus(ctx) : null;
  const attSettings = await getSetting("attendance");
  const approvals = await pendingApprovalCount(ctx);
  const announcements = await listAnnouncements(ctx, 3);

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${ctx.name.split(" ")[0]}`}
        description={isHr ? "Here is what is happening across TTraders Resources today." : isManager ? "Your team at a glance." : "Your workday at a glance."}
        actions={
          approvals > 0 ? (
            <Link href="/approvals" className="inline-flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-800 ring-1 ring-amber-600/20 hover:bg-amber-100">
              <AlarmClock className="size-4" /> {approvals} item(s) awaiting your approval
            </Link>
          ) : null
        }
      />

      {isAdmin && <AdminSection />}
      {isHr && <HrSection year={year} showPayroll={can(ctx, "payroll.view")} />}
      {isManager && <ManagerSection ctx={ctx} year={year} />}

      {self && today && (
        <div className="mt-6 grid gap-6 xl:grid-cols-3">
          <ClockCard
            today={today.today}
            shift={{ name: today.plan.shiftName, start: today.plan.start, end: today.plan.end, isHoliday: today.plan.isHoliday, holidayName: today.plan.holidayName }}
            clockInAt={today.record?.clockInAt?.toISOString() ?? null}
            clockOutAt={today.record?.clockOutAt?.toISOString() ?? null}
            status={today.record?.status ?? null}
            allowRemote={attSettings.allowRemoteClockIn}
            openPrevious={!!today.openPrev}
          />
          <Section title="Leave balance" description={`Calendar year ${year}`} actions={<Link href="/leave" className="text-sm font-medium text-primary hover:underline">Apply leave</Link>}>
            <ul className="space-y-3">
              {self.balances.map((b) => (
                <li key={b.name}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: b.color }} />{b.name}</span>
                    <span className="tabular font-medium">{fmtNum(b.available)} <span className="text-muted-foreground">/ {fmtNum(b.entitled)} days</span></span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${b.entitled ? Math.max(0, Math.min(100, (b.available / b.entitled) * 100)) : 0}%` }} />
                  </div>
                </li>
              ))}
              {!self.balances.length && <p className="text-sm text-muted-foreground">No leave entitlements configured.</p>}
            </ul>
          </Section>
          <div className="space-y-6">
            {self.latestPayslip && (
              <Section title="Latest payslip">
                <div className="flex items-end justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">{fmtMonth(self.latestPayslip.payrollItem.run.period.year, self.latestPayslip.payrollItem.run.period.month)}</p>
                    <p className="tabular text-2xl font-semibold">{fmtMoney(self.latestPayslip.payrollItem.netPay)}</p>
                    <p className="text-xs text-muted-foreground">Net pay</p>
                  </div>
                  <Link href={`/payslips/${self.latestPayslip.payrollItem.id}`} className="text-sm font-medium text-primary hover:underline">View payslip</Link>
                </div>
              </Section>
            )}
            <Section title="Upcoming public holidays">
              <ul className="space-y-2 text-sm">
                {self.holidays.map((h) => (
                  <li key={h.id} className="flex justify-between gap-3">
                    <span className="truncate">{h.name}</span>
                    <span className="shrink-0 text-muted-foreground">{fmtDate(h.date)}</span>
                  </li>
                ))}
                {!self.holidays.length && <p className="text-muted-foreground">None scheduled.</p>}
              </ul>
            </Section>
          </div>
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {self && (
          <Section title="My recent leave applications" contentClassName="px-0 py-0">
            {self.recentLeave.length ? (
              <Table>
                <TableBody>
                  {self.recentLeave.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="pl-5">{l.leaveType.name}</TableCell>
                      <TableCell className="text-muted-foreground">{fmtDate(l.startDate)}{l.endDate.getTime() !== l.startDate.getTime() ? ` – ${fmtDate(l.endDate)}` : ""}</TableCell>
                      <TableCell className="pr-5 text-right"><StatusBadge status={l.status} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <EmptyState title="No leave applications yet" />
            )}
          </Section>
        )}
        <Section title="Announcements" actions={<Link href="/announcements" className="text-sm font-medium text-primary hover:underline">View all</Link>}>
          {announcements.length ? (
            <ul className="divide-y">
              {announcements.map((a) => (
                <li key={a.id} className="py-3 first:pt-0 last:pb-0">
                  <p className="flex items-center gap-2 text-sm font-medium">{a.title}{a.isPinned && <StatusBadge tone="info" label="Pinned" />}</p>
                  <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{a.body}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{relativeTime(a.publishedAt)}{a.department ? ` · ${a.department.name}` : ""}</p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No announcements" />
          )}
        </Section>
      </div>
    </>
  );
}

async function HrSection({ year, showPayroll }: { year: number; showPayroll: boolean }) {
  const range = defaultRange();
  const k = await hrKpis(range);
  const headcount = await headcountByDepartment();
  const trend = await attendanceTrend(14);
  const leave = await leaveByType(year);
  const payroll = showPayroll ? await payrollTrend(6) : [];
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active employees" value={k.active} hint={`${k.total} on record`} icon={<Users />} href="/employees" />
        <StatCard label="Attendance rate (MTD)" value={k.attendanceRate === null ? "—" : `${k.attendanceRate}%`} hint={`${k.lateCount} late arrival(s) this month`} icon={<Timer />} tone="success" href="/attendance/records" />
        <StatCard label="Pending leave" value={k.pendingLeave} hint="Awaiting manager or HR" icon={<CalendarClock />} tone="warning" href="/leave/manage" />
        {showPayroll && k.payroll ? (
          <StatCard label={`Net payroll ${k.payroll.period}`} value={fmtMoney(k.payroll.net)} hint={`Employer cost ${fmtMoney(k.payroll.employerCost)}`} icon={<Banknote />} tone="blue" href="/payroll" />
        ) : (
          <StatCard label="Late arrivals (MTD)" value={k.lateCount} icon={<AlarmClock />} tone="warning" href="/attendance/records" />
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="New hires (MTD)" value={k.newHires} icon={<UserPlus />} tone="blue" />
        <StatCard label="Separations (MTD)" value={k.separated} icon={<UserMinus />} tone="danger" />
        <StatCard label="Open applications" value={Object.entries(k.pipeline).filter(([s]) => !["HIRED", "REJECTED", "WITHDRAWN"].includes(s)).reduce((a, [, v]) => a + v, 0)} hint={`${k.pipeline.OFFERED ?? 0} at offer stage`} icon={<Briefcase />} href="/recruitment" />
        <StatCard label="Training completion" value={k.trainingCompletionRate === null ? "—" : `${k.trainingCompletionRate}%`} icon={<GraduationCap />} tone="success" href="/training" />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Section title="Attendance — last 14 days" description="Daily records by status, all employees">
          {trend.length ? <AttendanceTrendChart data={trend} /> : <EmptyState title="No attendance recorded yet" />}
        </Section>
        <Section title="Headcount by department" description="Active employees">
          <HeadcountChart data={headcount} />
        </Section>
        {showPayroll && (
          <Section title="Payroll cost trend" description="Approved regular runs, last 6 months">
            {payroll.length ? <PayrollTrendChart data={payroll} /> : <EmptyState title="No approved payroll yet" />}
          </Section>
        )}
        <Section title={`Leave taken by type — ${year}`} description="Approved leave days">
          {leave.length ? <LeaveByTypeChart data={leave} /> : <EmptyState title="No approved leave this year" />}
        </Section>
      </div>
    </div>
  );
}

async function ManagerSection({ ctx, year }: { ctx: Awaited<ReturnType<typeof requirePagePermission>>; year: number }) {
  const o = await managerOverview(ctx);
  const trend = o.teamIds.length ? await attendanceTrend(14, o.teamIds) : [];
  const leave = o.teamIds.length ? await leaveByType(year, o.teamIds) : [];
  const inToday = o.members.filter((m) => ["PRESENT", "LATE", "HALF_DAY"].includes(m.today)).length;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Team members" value={o.members.length} icon={<Users />} href="/employees" />
        <StatCard label="In today" value={`${inToday} / ${o.members.length}`} icon={<Timer />} tone="success" href="/attendance/records" />
        <StatCard label="Leave to approve" value={o.pendingLeave} icon={<CalendarClock />} tone="warning" href="/approvals" />
        <StatCard label="Reviews to complete" value={o.pendingReviews} hint={`${o.pendingOt} overtime claim(s) pending`} icon={<GraduationCap />} tone="blue" href="/performance/reviews" />
      </div>
      <div className="grid gap-6 xl:grid-cols-5">
        <Section title="Team today" className="xl:col-span-2" contentClassName="px-0 py-0">
          {o.members.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Name</TableHead>
                  <TableHead>In</TableHead>
                  <TableHead className="pr-5 text-right">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {o.members.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="pl-5">
                      <Link href={`/employees/${m.id}`} className="font-medium hover:underline">{m.firstName} {m.lastName}</Link>
                      <p className="text-xs text-muted-foreground">{m.position?.title}</p>
                    </TableCell>
                    <TableCell className="tabular">{fmtTime(m.clockInAt)}</TableCell>
                    <TableCell className="pr-5 text-right">{m.today === "NOT_CLOCKED_IN" ? <StatusBadge tone="neutral" label="Not in yet" /> : <StatusBadge status={m.today} />}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <EmptyState title="No direct reports" />
          )}
        </Section>
        <Section title="Team attendance — last 14 days" className="xl:col-span-3">
          {trend.length ? <AttendanceTrendChart data={trend} /> : <EmptyState title="No attendance data" />}
        </Section>
      </div>
      {leave.length > 0 && (
        <Section title={`Team leave by type — ${year}`}>
          <LeaveByTypeChart data={leave} />
        </Section>
      )}
    </div>
  );
}

async function AdminSection() {
  const a = await adminOverview();
  return (
    <div className="mb-6 space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="User accounts" value={a.users} hint={`${a.activeUsers} active`} icon={<Users />} href="/admin/users" />
        <StatCard label="Active sessions" value={a.activeSessions} icon={<KeyRound />} tone="blue" />
        <StatCard label="Locked accounts" value={a.locked} icon={<Lock />} tone={a.locked ? "danger" : "success"} href="/admin/users?status=locked" />
        <StatCard label="Failed sign-ins (7 days)" value={a.failedLogins} icon={<ShieldAlert />} tone={a.failedLogins > 20 ? "danger" : "warning"} href="/admin/audit?category=SECURITY" />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Section title="Recent security events" contentClassName="px-0 py-0" actions={<Link href="/admin/audit?category=SECURITY" className="text-sm font-medium text-primary hover:underline">Audit log</Link>}>
          <ActivityTable rows={a.recentSecurity} />
        </Section>
        <Section title="Recent activity" contentClassName="px-0 py-0" actions={<Link href="/admin/audit" className="text-sm font-medium text-primary hover:underline">Audit log</Link>}>
          <ActivityTable rows={a.recentActivity} />
        </Section>
      </div>
      <Section title="Users by role">
        <div className="flex flex-wrap gap-3">
          {a.roles.map((r) => (
            <div key={r.name} className="rounded-lg border px-4 py-2">
              <p className="text-xs text-muted-foreground">{r.name}</p>
              <p className="tabular text-lg font-semibold">{r.users}</p>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}

function ActivityTable({ rows }: { rows: { id: string; action: string; summary: string; createdAt: Date; actor: { name: string } | null }[] }) {
  if (!rows.length) return <EmptyState title="Nothing yet" />;
  return (
    <Table>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id}>
            <TableCell className="max-w-0 pl-5">
              <p className="truncate text-sm font-medium">{humanize(r.action)}</p>
              <p className="truncate text-xs text-muted-foreground">{r.actor?.name ?? "System"} · {r.summary}</p>
            </TableCell>
            <TableCell className="w-36 pr-5 text-right text-xs whitespace-nowrap text-muted-foreground">{fmtDateTime(r.createdAt)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
