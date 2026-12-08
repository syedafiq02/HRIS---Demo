import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { db } from "@/lib/db";
import { requirePagePermission, can } from "@/server/auth/current";
import { available, leaveCalendar, listLeaveRequests } from "@/server/services/leave";
import { orgOptions } from "@/server/services/organization";
import { resolveScope, employeeScopeWhere } from "@/server/auth/scope";
import { EmptyState, FilterBar, FilterField, NativeInput, NativeSelect, PageHeader, Pager, Section, StatusBadge } from "@/components/app/ui-kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fmtDate, fmtMonth, fmtNum, humanize } from "@/lib/format";
import { flat, sp, spDate, spEnum, spPage, spUuid } from "@/lib/search-params";
import { addDaysISO, eachDate, fromDbDate, isoWeekday, monthBounds, todayISO } from "@/lib/time";
import { AdjustBalanceDialog, AllocateYearButton, CancelLeaveButton } from "../forms";

export const metadata: Metadata = { title: "Leave Management" };
const STATUSES = ["PENDING_MANAGER", "PENDING_HR", "APPROVED", "REJECTED", "CANCELLED"] as const;
const TABS = ["requests", "calendar", "balances"] as const;

export default async function LeaveManagePage({ searchParams }: PageProps<"/leave/manage">) {
  const ctx = await requirePagePermission("leave.view.all", "leave.approve.team");
  const params = await searchParams;
  const tab = spEnum(params, "tab", TABS) ?? "requests";
  const year = Number(todayISO().slice(0, 4));
  const org = await orgOptions();
  const types = await db.leaveType.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
  const canAdjust = can(ctx, "leave.balance.adjust");

  return (
    <>
      <PageHeader
        title="Leave Management"
        description={can(ctx, "leave.view.all") ? "All leave applications, the leave calendar and balances." : "Your team's leave applications and calendar."}
        actions={canAdjust ? <><AdjustBalanceDialog employees={org.employees} types={types.filter((t) => t.hasBalance).map((t) => ({ value: t.id, label: t.name }))} year={year} /><AllocateYearButton year={year + 1} /></> : undefined}
      />
      <Tabs value={tab} className="mb-4">
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t} value={t} asChild>
              <Link href={`/leave/manage?tab=${t}`}>{humanize(t)}</Link>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {tab === "requests" && <Requests ctx={ctx} params={params} org={org} types={types} />}
      {tab === "calendar" && <Calendar ctx={ctx} month={sp(params, "month")} />}
      {tab === "balances" && <Balances ctx={ctx} year={year} types={types.filter((t) => t.hasBalance)} departmentId={spUuid(params, "departmentId")} departments={org.departments} />}
    </>
  );
}

type Ctx = Awaited<ReturnType<typeof requirePagePermission>>;
type SP = Record<string, string | string[] | undefined>;

async function Requests({ ctx, params, org, types }: { ctx: Ctx; params: SP; org: Awaited<ReturnType<typeof orgOptions>>; types: { id: string; name: string }[] }) {
  const page = spPage(params);
  const f = { status: spEnum(params, "status", STATUSES), leaveTypeId: spUuid(params, "leaveTypeId"), departmentId: spUuid(params, "departmentId"), from: spDate(params, "from"), to: spDate(params, "to"), q: sp(params, "q"), page, pageSize: 20 };
  const { rows, total } = await listLeaveRequests(ctx, f);
  const isHr = can(ctx, "leave.approve.hr");
  return (
    <Section contentClassName="px-0 py-0">
      <FilterBar action="/leave/manage" resetHref="/leave/manage">
        <input type="hidden" name="tab" value="requests" />
        <FilterField label="Status"><NativeSelect name="status" defaultValue={f.status} options={STATUSES.map((s) => ({ value: s, label: humanize(s) }))} /></FilterField>
        <FilterField label="Leave type"><NativeSelect name="leaveTypeId" defaultValue={f.leaveTypeId} options={types.map((t) => ({ value: t.id, label: t.name }))} /></FilterField>
        <FilterField label="Department"><NativeSelect name="departmentId" defaultValue={f.departmentId} options={org.departments} /></FilterField>
        <FilterField label="From"><NativeInput type="date" name="from" defaultValue={f.from} /></FilterField>
        <FilterField label="To"><NativeInput type="date" name="to" defaultValue={f.to} /></FilterField>
        <FilterField label="Search"><NativeInput name="q" defaultValue={f.q} placeholder="Name or employee no." /></FilterField>
      </FilterBar>
      {rows.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">Employee</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Dates</TableHead>
              <TableHead className="text-right">Days</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="pr-5" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="pl-5">
                  <Link href={`/employees/${r.employee.id}`} className="font-medium hover:underline">{r.employee.firstName} {r.employee.lastName}</Link>
                  <p className="text-xs text-muted-foreground">{r.employee.employeeNo} · {r.employee.department?.name}</p>
                </TableCell>
                <TableCell><span className="mr-1.5 inline-block size-2 rounded-full" style={{ background: r.leaveType.color }} />{r.leaveType.name}</TableCell>
                <TableCell className="whitespace-nowrap">{fmtDate(r.startDate)}{r.endDate.getTime() !== r.startDate.getTime() ? ` – ${fmtDate(r.endDate)}` : ""}{r.dayPortion !== "FULL" ? ` (${r.dayPortion})` : ""}</TableCell>
                <TableCell className="tabular text-right">{fmtNum(r.days)}</TableCell>
                <TableCell className="max-w-56 truncate" title={r.reason}>{r.reason}</TableCell>
                <TableCell><StatusBadge status={r.status} /></TableCell>
                <TableCell className="pr-5 text-right">{isHr && ["PENDING_MANAGER", "PENDING_HR", "APPROVED"].includes(r.status) && <CancelLeaveButton id={r.id} />}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <EmptyState title="No leave applications match these filters" />
      )}
      <Pager page={page} pageSize={20} total={total} basePath="/leave/manage" query={flat(params)} />
    </Section>
  );
}

async function Calendar({ ctx, month }: { ctx: Ctx; month?: string }) {
  const m = month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : todayISO().slice(0, 7);
  const y = Number(m.slice(0, 4));
  const mo = Number(m.slice(5, 7));
  const { start, end } = monthBounds(y, mo);
  const items = await leaveCalendar(ctx, start, end);
  const days = eachDate(start, end);
  const holidays = new Set((await db.holiday.findMany({ where: { date: { gte: new Date(`${start}T00:00:00Z`), lte: new Date(`${end}T00:00:00Z`) } } })).map((h) => fromDbDate(h.date)));
  const people = new Map<string, { name: string; entries: typeof items }>();
  for (const it of items) {
    const p = people.get(it.employee.id) ?? { name: `${it.employee.firstName} ${it.employee.lastName}`, entries: [] };
    p.entries.push(it);
    people.set(it.employee.id, p);
  }
  const prev = addDaysISO(start, -1).slice(0, 7);
  const next = addDaysISO(end, 1).slice(0, 7);
  return (
    <Section
      title={`Leave calendar — ${fmtMonth(y, mo)}`}
      description="Approved leave is solid; pending applications are striped."
      contentClassName="overflow-x-auto px-0 py-0"
      actions={
        <div className="flex gap-1">
          <Link aria-label="Previous month" href={`/leave/manage?tab=calendar&month=${prev}`} className="inline-flex size-8 items-center justify-center rounded-lg border hover:bg-muted"><ChevronLeft className="size-4" /></Link>
          <Link aria-label="Next month" href={`/leave/manage?tab=calendar&month=${next}`} className="inline-flex size-8 items-center justify-center rounded-lg border hover:bg-muted"><ChevronRight className="size-4" /></Link>
        </div>
      }
    >
      {people.size ? (
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 min-w-44 border-b bg-card px-4 py-2 text-left font-medium">Employee</th>
              {days.map((d) => (
                <th key={d} className={`w-7 border-b px-0 py-2 text-center font-normal ${isoWeekday(d) > 5 || holidays.has(d) ? "bg-muted/60 text-muted-foreground" : ""}`}>{Number(d.slice(8))}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...people.values()].map((p) => (
              <tr key={p.name}>
                <td className="sticky left-0 z-10 border-b bg-card px-4 py-1.5 font-medium whitespace-nowrap">{p.name}</td>
                {days.map((d) => {
                  const e = p.entries.find((x) => fromDbDate(x.startDate) <= d && fromDbDate(x.endDate) >= d);
                  const off = isoWeekday(d) > 5 || holidays.has(d);
                  return (
                    <td key={d} className={`h-8 border-b p-0.5 ${off ? "bg-muted/60" : ""}`}>
                      {e && !off && (
                        <div
                          title={`${e.leaveType.name} · ${humanize(e.status)}`}
                          className="h-full w-full rounded-sm"
                          style={{ background: e.status === "APPROVED" ? e.leaveType.color : `repeating-linear-gradient(45deg, ${e.leaveType.color}55 0 3px, transparent 3px 6px)`, outline: e.status === "APPROVED" ? undefined : `1px solid ${e.leaveType.color}` }}
                        />
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <EmptyState title="No leave in this month" />
      )}
    </Section>
  );
}

async function Balances({ ctx, year, types, departmentId, departments }: { ctx: Ctx; year: number; types: { id: string; name: string; genderRestriction: string | null }[]; departmentId?: string; departments: { value: string; label: string }[] }) {
  const scope = await resolveScope(ctx, { all: "leave.view.all", team: "leave.approve.team" });
  const employees = await db.employee.findMany({
    where: { deletedAt: null, status: { in: ["ACTIVE", "PROBATION", "ON_LEAVE"] }, ...employeeScopeWhere(scope), ...(departmentId ? { departmentId } : {}) },
    orderBy: { firstName: "asc" },
    select: { id: true, firstName: true, lastName: true, employeeNo: true, gender: true, leaveBalances: { where: { year } } },
  });
  return (
    <Section title={`Leave balances — ${year}`} description="Available days (entitled + carried + adjusted − taken − pending)." contentClassName="px-0 py-0">
      <FilterBar action="/leave/manage" resetHref="/leave/manage?tab=balances">
        <input type="hidden" name="tab" value="balances" />
        <FilterField label="Department"><NativeSelect name="departmentId" defaultValue={departmentId} options={departments} /></FilterField>
      </FilterBar>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-5">Employee</TableHead>
            {types.map((t) => <TableHead key={t.id} className="text-right">{t.name}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {employees.map((e) => (
            <TableRow key={e.id}>
              <TableCell className="pl-5"><Link href={`/employees/${e.id}?tab=leave`} className="font-medium hover:underline">{e.firstName} {e.lastName}</Link> <span className="text-xs text-muted-foreground">{e.employeeNo}</span></TableCell>
              {types.map((t) => {
                const b = e.leaveBalances.find((x) => x.leaveTypeId === t.id);
                const na = t.genderRestriction && t.genderRestriction !== e.gender;
                return <TableCell key={t.id} className="tabular text-right">{na ? <span className="text-muted-foreground">n/a</span> : b ? fmtNum(available(b)) : <span className="text-muted-foreground">—</span>}</TableCell>;
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  );
}
