import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Clock, Tags } from "lucide-react";
import { forbidden } from "next/navigation";
import { requirePagePermission, can } from "@/server/auth/current";
import { jsonStringArray } from "@/lib/json-array";
import type { EmploymentType } from "@/generated/prisma/client";
import { getCompany, getSetting } from "@/server/services/settings";
import { listHolidaysForConfig, listLeaveTypesForConfig, listShiftsForConfig } from "@/server/services/config";
import { EmptyState, PageHeader, Section, StatusBadge } from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fmtDate, fmtNum, humanize } from "@/lib/format";
import { sp, spEnum } from "@/lib/search-params";
import { fromDbDate, todayISO } from "@/lib/time";
import type { CurrentAuth } from "@/server/auth/current";
import { CompanyForm, DeleteHoliday, HolidayDialog, LeavePolicyDialog, LeaveTypeDialog, PreferenceForm, ScheduleDialog, ShiftDialog, type PrefKey } from "./forms";

export const metadata: Metadata = { title: "Settings" };

const TABS = [
  { key: "company", label: "Company", perm: "settings.manage" },
  { key: "preferences", label: "Preferences", perm: "settings.manage" },
  { key: "leave", label: "Leave types", perm: "leave.configure" },
  { key: "attendance", label: "Shifts & holidays", perm: "attendance.configure" },
  { key: "payroll", label: "Payroll", perm: "payroll.configure" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export default async function SettingsPage({ searchParams }: PageProps<"/admin/settings">) {
  const ctx = await requirePagePermission("settings.manage", "attendance.configure", "leave.configure", "payroll.configure");
  const params = await searchParams;
  const visible = TABS.filter((t) => can(ctx, t.perm));
  const requested = spEnum(params, "tab", TABS.map((t) => t.key) as TabKey[]);
  const tab = requested ?? visible[0].key;
  if (!visible.some((t) => t.key === tab)) forbidden();

  return (
    <>
      <PageHeader title="Settings" description="Company profile, system preferences and HR configuration. Every change is audited." />
      <Tabs value={tab} className="mb-4">
        <TabsList>
          {visible.map((t) => (
            <TabsTrigger key={t.key} value={t.key} asChild>
              <Link href={`/admin/settings?tab=${t.key}`}>{t.label}</Link>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {tab === "company" && <CompanyTab />}
      {tab === "preferences" && <PreferencesTab />}
      {tab === "leave" && <LeaveTab ctx={ctx} />}
      {tab === "attendance" && <AttendanceTab ctx={ctx} year={Number(sp(params, "year", 4)) || Number(todayISO().slice(0, 4))} />}
      {tab === "payroll" && <PayrollTab />}
    </>
  );
}

async function CompanyTab() {
  const c = await getCompany();
  return (
    <Section title="Company profile" description="Shown on payslips, reports and the sign-in page." className="max-w-4xl">
      <CompanyForm
        values={{
          name: c.name, legalName: c.legalName ?? "", registrationNo: c.registrationNo ?? "", tagline: c.tagline ?? "", email: c.email ?? "", phone: c.phone ?? "", website: c.website ?? "",
          addressLine1: c.addressLine1 ?? "", addressLine2: c.addressLine2 ?? "", city: c.city ?? "", state: c.state ?? "", postcode: c.postcode ?? "",
          timezone: c.timezone, currency: c.currency, locale: c.locale, dateFormat: c.dateFormat as "dd MMM yyyy",
          epfEmployerNo: c.epfEmployerNo ?? "", socsoEmployerNo: c.socsoEmployerNo ?? "", taxEmployerNo: c.taxEmployerNo ?? "",
        }}
      />
    </Section>
  );
}

const PREF_SECTIONS: { key: PrefKey; title: string; description: string }[] = [
  { key: "payroll", title: "Payroll", description: "Rates and approval controls used by the payroll engine." },
  { key: "attendance", title: "Attendance", description: "Clock-in and overtime rules." },
  { key: "leave", title: "Leave", description: "Application limits and yearly allocation." },
  { key: "notifications", title: "Notifications", description: "Reminders and email delivery." },
];

async function PreferencesTab() {
  const values = await Promise.all(PREF_SECTIONS.map((s) => getSetting(s.key)));
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {PREF_SECTIONS.map((s, i) => (
        <Section key={s.key} title={s.title} description={s.description}>
          <PreferenceForm settingKey={s.key} values={values[i] as Record<string, unknown>} />
        </Section>
      ))}
    </div>
  );
}

async function LeaveTab({ ctx }: { ctx: CurrentAuth }) {
  const types = await listLeaveTypesForConfig(ctx);
  return (
    <Section title="Leave types" description="Rules and entitlement policies per leave type." actions={<LeaveTypeDialog />} contentClassName="px-0 py-0">
      {types.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">Leave type</TableHead>
              <TableHead>Rules</TableHead>
              <TableHead>Entitlement policies</TableHead>
              <TableHead className="pr-5 text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {types.map((t) => (
              <TableRow key={t.id} className="align-top">
                <TableCell className="pl-5">
                  <span className="flex items-center gap-2 font-medium">
                    <span className="size-2.5 rounded-full" style={{ background: t.color }} aria-hidden />
                    {t.name}
                  </span>
                  <span className="block font-mono text-xs text-muted-foreground">{t.code}</span>
                  {!t.isActive && <StatusBadge status="INACTIVE" className="mt-1" />}
                </TableCell>
                <TableCell className="max-w-64 text-xs whitespace-normal text-muted-foreground">
                  {[t.isPaid ? "Paid" : "Unpaid", FLOW_LABEL[t.approvalFlow], t.allowHalfDay && "half days", t.requiresAttachment && "document required", t.minNoticeDays ? `${t.minNoticeDays}d notice` : null, t.maxConsecutiveDays ? `max ${t.maxConsecutiveDays}d` : null, t.genderRestriction && `${humanize(t.genderRestriction)} only`, !t.hasBalance && "no balance"]
                    .filter(Boolean)
                    .join(" · ")}
                </TableCell>
                <TableCell className="whitespace-normal">
                  {t.hasBalance ? (
                    <ul className="space-y-1">
                      {t.policies.map((p) => (
                        <li key={p.id} className="flex flex-wrap items-center gap-2 text-sm">
                          <span className={p.isActive ? "" : "text-muted-foreground line-through"}>{p.name}</span>
                          <span className="tabular text-xs text-muted-foreground">
                            {p.minServiceMonths}–{p.maxServiceMonths ?? "∞"} mo · {fmtNum(p.entitlementDays)} d · c/f {fmtNum(p.carryForwardMaxDays)}
                          </span>
                          <LeavePolicyDialog
                            leaveTypeId={t.id}
                            typeName={t.name}
                            item={{ id: p.id, name: p.name, minServiceMonths: p.minServiceMonths, maxServiceMonths: p.maxServiceMonths, entitlementDays: Number(p.entitlementDays), carryForwardMaxDays: Number(p.carryForwardMaxDays), prorateFirstYear: p.prorateFirstYear, employmentTypes: jsonStringArray<EmploymentType>(p.employmentTypes), isActive: p.isActive }}
                          />
                        </li>
                      ))}
                      <li>
                        <LeavePolicyDialog leaveTypeId={t.id} typeName={t.name} />
                      </li>
                    </ul>
                  ) : (
                    <span className="text-xs text-muted-foreground">Not balance-tracked</span>
                  )}
                </TableCell>
                <TableCell className="pr-5 text-right">
                  <LeaveTypeDialog
                    item={{ id: t.id, code: t.code, name: t.name, description: t.description ?? "", color: t.color, isPaid: t.isPaid, requiresAttachment: t.requiresAttachment, allowHalfDay: t.allowHalfDay, countWeekends: t.countWeekends, countHolidays: t.countHolidays, genderRestriction: t.genderRestriction, minNoticeDays: t.minNoticeDays, maxConsecutiveDays: t.maxConsecutiveDays, allowNegative: t.allowNegative, hasBalance: t.hasBalance, approvalFlow: t.approvalFlow, isActive: t.isActive }}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <EmptyState icon={<Tags />} title="No leave types" />
      )}
    </Section>
  );
}

const DOW = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const FLOW_LABEL: Record<string, string> = { MANAGER_THEN_HR: "Manager, then HR", MANAGER_ONLY: "Manager only", HR_ONLY: "HR only" };

async function AttendanceTab({ ctx, year }: { ctx: CurrentAuth; year: number }) {
  const [{ shifts, schedules }, holidays] = await Promise.all([listShiftsForConfig(ctx), listHolidaysForConfig(ctx, year)]);
  const shiftOptions = shifts.filter((s) => s.isActive).map((s) => ({ value: s.id, label: `${s.name} (${s.startTime}–${s.endTime})` }));
  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title="Shifts" actions={<ShiftDialog />} contentClassName="px-0 py-0">
          {shifts.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Shift</TableHead>
                  <TableHead>Hours</TableHead>
                  <TableHead>Break / grace</TableHead>
                  <TableHead className="pr-5 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shifts.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="pl-5">
                      <span className="block font-medium">{s.name}</span>
                      <span className="block font-mono text-xs text-muted-foreground">
                        {s.code}
                        {!s.isActive && " · inactive"}
                      </span>
                    </TableCell>
                    <TableCell className="tabular">
                      {s.startTime}–{s.endTime}
                    </TableCell>
                    <TableCell className="tabular text-muted-foreground">
                      {s.breakMinutes} / {s.graceMinutes} min
                    </TableCell>
                    <TableCell className="pr-5 text-right">
                      <ShiftDialog item={{ id: s.id, code: s.code, name: s.name, startTime: s.startTime, endTime: s.endTime, breakMinutes: s.breakMinutes, graceMinutes: s.graceMinutes, halfDayMinutes: s.halfDayMinutes, isActive: s.isActive }} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <EmptyState icon={<Clock />} title="No shifts" />
          )}
        </Section>
        <Section title="Work schedules" description="Weekly patterns assigned to employees." actions={<ScheduleDialog shifts={shiftOptions} />} contentClassName="px-0 py-0">
          {schedules.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Schedule</TableHead>
                  <TableHead>Week</TableHead>
                  <TableHead className="text-right">Staff</TableHead>
                  <TableHead className="pr-5 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {schedules.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="pl-5">
                      <span className="flex items-center gap-2 font-medium">
                        {s.name} {s.isDefault && <StatusBadge tone="info" label="Default" />}
                      </span>
                      <span className="block font-mono text-xs text-muted-foreground">{s.code}</span>
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-0.5" aria-label="Working days">
                        {DOW.map((d, i) => {
                          const day = s.days.find((x) => x.dayOfWeek === i + 1);
                          return (
                            <span key={d} title={`${d}: ${day?.shift?.code ?? "Rest"}`} className={`flex size-5 items-center justify-center rounded text-[11px] font-medium ${day?.shift ? "bg-[#142b45]/10 text-[#142b45]" : "bg-slate-100 text-slate-400"}`}>
                              {d[0]}
                            </span>
                          );
                        })}
                      </div>
                    </TableCell>
                    <TableCell className="tabular text-right">{s._count.employees}</TableCell>
                    <TableCell className="pr-5 text-right">
                      <ScheduleDialog shifts={shiftOptions} item={{ id: s.id, code: s.code, name: s.name, description: s.description, isDefault: s.isDefault, days: s.days.map((d) => ({ dayOfWeek: d.dayOfWeek, shiftId: d.shiftId })) }} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <EmptyState icon={<Clock />} title="No schedules" />
          )}
        </Section>
      </div>
      <Section
        title={`Holidays ${year}`}
        description="Public and company holidays. Leave days and attendance exclude these dates. Check the official gazette each year; state holidays vary."
        actions={
          <div className="flex items-center gap-1">
            <Button asChild variant="ghost" size="sm">
              <Link href={`/admin/settings?tab=attendance&year=${year - 1}`}>← {year - 1}</Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href={`/admin/settings?tab=attendance&year=${year + 1}`}>{year + 1} →</Link>
            </Button>
            <HolidayDialog />
          </div>
        }
        contentClassName="px-0 py-0"
      >
        {holidays.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Date</TableHead>
                <TableHead>Holiday</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="pr-5 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {holidays.map((h) => {
                const date = fromDbDate(h.date);
                return (
                  <TableRow key={h.id}>
                    <TableCell className="tabular pl-5">{fmtDate(date)}</TableCell>
                    <TableCell className="font-medium">{h.name}</TableCell>
                    <TableCell>
                      <StatusBadge tone={h.type === "PUBLIC" ? "info" : "navy"} label={humanize(h.type)} />
                    </TableCell>
                    <TableCell className="pr-5">
                      <div className="flex justify-end gap-1">
                        <HolidayDialog item={{ id: h.id, date, name: h.name, type: h.type }} />
                        <DeleteHoliday id={h.id} name={h.name} />
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <EmptyState icon={<CalendarDays />} title={`No holidays for ${year}`} />
        )}
      </Section>
    </div>
  );
}

function PayrollTab() {
  return (
    <Section title="Payroll configuration" description="Salary components and statutory rate tables are managed in the Payroll module.">
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <Link href="/payroll/components">Salary components</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/payroll/statutory">Statutory rules (EPF, SOCSO, EIS, PCB)</Link>
        </Button>
      </div>
    </Section>
  );
}
