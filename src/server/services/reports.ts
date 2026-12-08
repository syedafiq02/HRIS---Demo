import { db } from "@/lib/db";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import { fromDbDate, type ISODate, isISODate, localTime, todayISO, toDbDate } from "@/lib/time";
import type { Prisma } from "@/generated/prisma/client";
import { can, type AuthContext } from "../auth/context";
import { managedEmployeeIds } from "../auth/scope";
import { annualRemuneration, contributionReport } from "./payroll";
import { available } from "./leave";

export type ColumnType = "text" | "number" | "money" | "date" | "percent";
export type Column = { key: string; label: string; type?: ColumnType };
export type ReportResult = { title: string; subtitle: string; columns: Column[]; rows: Record<string, string | number | null>[]; totals?: Record<string, number> };

export type ReportFilters = { from: ISODate; to: ISODate; departmentId?: string; employeeId?: string; year: number; periodId?: string; cycleId?: string };

export type ReportDef = {
  key: string;
  title: string;
  group: "Employees" | "Attendance" | "Leave" | "Payroll" | "Recruitment" | "Performance" | "Training";
  description: string;
  sensitive?: boolean;
  filters: ("range" | "department" | "employee" | "year" | "period" | "cycle")[];
};

export const REPORTS: ReportDef[] = [
  { key: "employees", title: "Employee Directory", group: "Employees", description: "Headcount listing with department, position and status.", filters: ["department"] },
  { key: "movements", title: "Joiners & Leavers", group: "Employees", description: "New hires and separations within the date range.", filters: ["range", "department"] },
  { key: "attendance", title: "Attendance Register", group: "Attendance", description: "Daily attendance records with clock times and hours.", filters: ["range", "department", "employee"] },
  { key: "attendance-summary", title: "Attendance Summary", group: "Attendance", description: "Per-employee totals: present, late, absent, leave, hours and overtime.", filters: ["range", "department"] },
  { key: "leave", title: "Leave Applications", group: "Leave", description: "Leave applications by date range and status.", filters: ["range", "department", "employee"] },
  { key: "leave-balances", title: "Leave Balances", group: "Leave", description: "Entitlement, taken, pending and available days per leave type.", filters: ["year", "department"] },
  { key: "payroll-register", title: "Payroll Register", group: "Payroll", description: "Earnings, deductions and net pay per employee for a period.", sensitive: true, filters: ["period", "department"] },
  { key: "statutory", title: "Statutory Contributions (EPF/SOCSO/EIS/PCB)", group: "Payroll", description: "Employer and employee contributions for a period — prepares data for KWSP, PERKESO and LHDN submission.", sensitive: true, filters: ["period"] },
  { key: "annual-remuneration", title: "Annual Remuneration (EA / C.P.8D basis)", group: "Payroll", description: "Yearly remuneration and deductions per employee — basis for EA Forms and C.P.8D / Form E.", sensitive: true, filters: ["year"] },
  { key: "recruitment", title: "Recruitment Pipeline", group: "Recruitment", description: "Applications per vacancy and stage.", filters: ["range", "department"] },
  { key: "performance", title: "Performance Results", group: "Performance", description: "Review status and scores per employee for a cycle.", filters: ["cycle", "department"] },
  { key: "training", title: "Training Participation", group: "Training", description: "Enrolments, completion and hours per employee.", filters: ["range", "department"] },
];

type Access = { kind: "all" } | { kind: "team"; ids: string[] };

async function accessFor(ctx: AuthContext, def: ReportDef): Promise<Access> {
  if (def.sensitive) {
    if (!can(ctx, "reports.payroll")) throw new ForbiddenError("Payroll reports require payroll reporting access.");
    return { kind: "all" };
  }
  if (can(ctx, "reports.hr")) return { kind: "all" };
  if (can(ctx, "reports.team") && ctx.employeeId) return { kind: "team", ids: await managedEmployeeIds(ctx.employeeId) };
  throw new ForbiddenError();
}

export function visibleReports(ctx: AuthContext) {
  return REPORTS.filter((r) => (r.sensitive ? can(ctx, "reports.payroll") : can(ctx, "reports.hr") || can(ctx, "reports.team")));
}

export function parseFilters(sp: Record<string, string | undefined>): ReportFilters {
  const today = todayISO();
  const from = sp.from && isISODate(sp.from) ? sp.from : `${today.slice(0, 8)}01`;
  const to = sp.to && isISODate(sp.to) ? sp.to : today;
  const year = Number(sp.year) >= 2000 && Number(sp.year) <= 2100 ? Number(sp.year) : Number(today.slice(0, 4));
  return { from, to, year, departmentId: sp.departmentId || undefined, employeeId: sp.employeeId || undefined, periodId: sp.periodId || undefined, cycleId: sp.cycleId || undefined };
}

const name = (e: { firstName: string; lastName: string }) => `${e.firstName} ${e.lastName}`;

export async function runReport(ctx: AuthContext, key: string, f: ReportFilters): Promise<ReportResult> {
  const def = REPORTS.find((r) => r.key === key);
  if (!def) throw new NotFoundError("Report");
  const access = await accessFor(ctx, def);
  const empWhere: Prisma.EmployeeWhereInput = {
    deletedAt: null,
    ...(f.departmentId ? { departmentId: f.departmentId } : {}),
    ...(access.kind === "team" ? { id: { in: access.ids } } : {}),
  };
  const idFilter = f.employeeId ? { employeeId: f.employeeId } : {};
  const range = `${f.from} to ${f.to}`;

  switch (key) {
    case "employees": {
      const rows = await db.employee.findMany({ where: empWhere, orderBy: { employeeNo: "asc" }, include: { department: true, position: true, manager: true } });
      return {
        title: def.title,
        subtitle: `As at ${todayISO()} — ${rows.length} employee(s)`,
        columns: [
          { key: "no", label: "Employee No" }, { key: "name", label: "Name" }, { key: "department", label: "Department" }, { key: "position", label: "Position" },
          { key: "manager", label: "Manager" }, { key: "type", label: "Type" }, { key: "status", label: "Status" }, { key: "joinDate", label: "Join Date", type: "date" },
        ],
        rows: rows.map((e) => ({ no: e.employeeNo, name: name(e), department: e.department?.name ?? "—", position: e.position?.title ?? "—", manager: e.manager ? name(e.manager) : "—", type: e.employmentType, status: e.status, joinDate: fromDbDate(e.joinDate) })),
      };
    }
    case "movements": {
      const [joiners, leavers] = await Promise.all([
        db.employee.findMany({ where: { ...empWhere, joinDate: { gte: toDbDate(f.from), lte: toDbDate(f.to) } }, include: { department: true, position: true } }),
        db.employee.findMany({ where: { ...empWhere, exitDate: { gte: toDbDate(f.from), lte: toDbDate(f.to) } }, include: { department: true, position: true } }),
      ]);
      const rows = [
        ...joiners.map((e) => ({ movement: "Joined", date: fromDbDate(e.joinDate), no: e.employeeNo, name: name(e), department: e.department?.name ?? "—", position: e.position?.title ?? "—", status: e.status })),
        ...leavers.map((e) => ({ movement: "Left", date: fromDbDate(e.exitDate!), no: e.employeeNo, name: name(e), department: e.department?.name ?? "—", position: e.position?.title ?? "—", status: e.status })),
      ].sort((a, b) => a.date.localeCompare(b.date));
      return { title: def.title, subtitle: `${range} — ${joiners.length} joiner(s), ${leavers.length} leaver(s)`, columns: [{ key: "movement", label: "Movement" }, { key: "date", label: "Date", type: "date" }, { key: "no", label: "Employee No" }, { key: "name", label: "Name" }, { key: "department", label: "Department" }, { key: "position", label: "Position" }, { key: "status", label: "Status" }], rows };
    }
    case "attendance": {
      const rows = await db.attendanceRecord.findMany({ where: { ...idFilter, workDate: { gte: toDbDate(f.from), lte: toDbDate(f.to) }, employee: empWhere }, orderBy: [{ workDate: "asc" }, { employee: { employeeNo: "asc" } }], include: { employee: true }, take: 5000 });
      return {
        title: def.title,
        subtitle: `${range} — ${rows.length} record(s)`,
        columns: [{ key: "date", label: "Date", type: "date" }, { key: "no", label: "Employee No" }, { key: "name", label: "Name" }, { key: "in", label: "Clock In" }, { key: "out", label: "Clock Out" }, { key: "mode", label: "Mode" }, { key: "hours", label: "Hours", type: "number" }, { key: "late", label: "Late (min)", type: "number" }, { key: "ot", label: "OT (min)", type: "number" }, { key: "status", label: "Status" }],
        rows: rows.map((r) => ({ date: fromDbDate(r.workDate), no: r.employee.employeeNo, name: name(r.employee), in: r.clockInAt ? localTime(r.clockInAt) : "—", out: r.clockOutAt ? localTime(r.clockOutAt) : "—", mode: r.workMode, hours: Math.round((r.workedMinutes / 60) * 100) / 100, late: r.lateMinutes, ot: r.overtimeMinutes, status: r.status })),
      };
    }
    case "attendance-summary": {
      const employees = await db.employee.findMany({ where: { ...empWhere, status: { in: ["ACTIVE", "PROBATION", "ON_LEAVE"] } }, orderBy: { employeeNo: "asc" }, include: { department: true } });
      const recs = await db.attendanceRecord.findMany({ where: { workDate: { gte: toDbDate(f.from), lte: toDbDate(f.to) }, employeeId: { in: employees.map((e) => e.id) } }, select: { employeeId: true, status: true, workedMinutes: true, overtimeMinutes: true } });
      const rows = employees.map((e) => {
        const mine = recs.filter((r) => r.employeeId === e.id);
        const cnt = (s: string) => mine.filter((r) => r.status === s).length;
        const present = cnt("PRESENT") + cnt("LATE") + cnt("HALF_DAY");
        const absent = cnt("ABSENT");
        return { no: e.employeeNo, name: name(e), department: e.department?.name ?? "—", present, late: cnt("LATE"), halfDay: cnt("HALF_DAY"), absent, leave: cnt("ON_LEAVE"), hours: Math.round(mine.reduce((a, r) => a + r.workedMinutes, 0) / 6) / 10, ot: Math.round(mine.reduce((a, r) => a + r.overtimeMinutes, 0) / 6) / 10, rate: present + absent ? Math.round((present / (present + absent)) * 1000) / 10 : null };
      });
      return { title: def.title, subtitle: range, columns: [{ key: "no", label: "Employee No" }, { key: "name", label: "Name" }, { key: "department", label: "Department" }, { key: "present", label: "Present", type: "number" }, { key: "late", label: "Late", type: "number" }, { key: "halfDay", label: "Half Day", type: "number" }, { key: "absent", label: "Absent", type: "number" }, { key: "leave", label: "On Leave", type: "number" }, { key: "hours", label: "Hours", type: "number" }, { key: "ot", label: "OT Hours", type: "number" }, { key: "rate", label: "Attendance %", type: "percent" }], rows };
    }
    case "leave": {
      const rows = await db.leaveRequest.findMany({ where: { ...idFilter, startDate: { lte: toDbDate(f.to) }, endDate: { gte: toDbDate(f.from) }, employee: empWhere }, orderBy: { startDate: "asc" }, include: { employee: true, leaveType: true } });
      return {
        title: def.title,
        subtitle: `${range} — ${rows.length} application(s)`,
        columns: [{ key: "no", label: "Employee No" }, { key: "name", label: "Name" }, { key: "type", label: "Leave Type" }, { key: "start", label: "Start", type: "date" }, { key: "end", label: "End", type: "date" }, { key: "portion", label: "Portion" }, { key: "days", label: "Days", type: "number" }, { key: "status", label: "Status" }],
        rows: rows.map((r) => ({ no: r.employee.employeeNo, name: name(r.employee), type: r.leaveType.name, start: fromDbDate(r.startDate), end: fromDbDate(r.endDate), portion: r.dayPortion, days: Number(r.days), status: r.status })),
        totals: { days: rows.filter((r) => r.status === "APPROVED").reduce((a, r) => a + Number(r.days), 0) },
      };
    }
    case "leave-balances": {
      const balances = await db.leaveBalance.findMany({ where: { year: f.year, employee: empWhere }, include: { employee: true, leaveType: true }, orderBy: [{ employee: { employeeNo: "asc" } }, { leaveType: { sortOrder: "asc" } }] });
      return {
        title: def.title,
        subtitle: `Year ${f.year}`,
        columns: [{ key: "no", label: "Employee No" }, { key: "name", label: "Name" }, { key: "type", label: "Leave Type" }, { key: "entitled", label: "Entitled", type: "number" }, { key: "cf", label: "Carried Fwd", type: "number" }, { key: "adjusted", label: "Adjusted", type: "number" }, { key: "taken", label: "Taken", type: "number" }, { key: "pending", label: "Pending", type: "number" }, { key: "available", label: "Available", type: "number" }],
        rows: balances.map((b) => ({ no: b.employee.employeeNo, name: name(b.employee), type: b.leaveType.name, entitled: Number(b.entitled), cf: Number(b.carriedForward), adjusted: Number(b.adjusted), taken: Number(b.taken), pending: Number(b.pending), available: available(b) })),
      };
    }
    case "payroll-register": {
      const run = f.periodId ? await db.payrollRun.findFirst({ where: { periodId: f.periodId, type: "REGULAR", status: { not: "REVERSED" } }, include: { period: true } }) : null;
      if (!run) return { title: def.title, subtitle: "Select a payroll period with a calculated run", columns: [], rows: [] };
      const items = await db.payrollItem.findMany({ where: { runId: run.id, employee: empWhere }, orderBy: { employee: { employeeNo: "asc" } } });
      const rows = items.map((i) => {
        const s = i.snapshot as { employeeNo: string; name: string; department: string | null };
        return { no: s.employeeNo, name: s.name, department: s.department ?? "—", basic: Number(i.basicSalary), gross: Number(i.grossEarnings), epf: Number(i.employeeEpf), socso: Number(i.employeeSocso), eis: Number(i.employeeEis), pcb: Number(i.pcb), deductions: Number(i.totalDeductions), net: Number(i.netPay), employerEpf: Number(i.employerEpf), employerSocso: Number(i.employerSocso), employerEis: Number(i.employerEis) };
      });
      const sum = (k: keyof (typeof rows)[number]) => Math.round(rows.reduce((a, r) => a + (r[k] as number), 0) * 100) / 100;
      return {
        title: def.title,
        subtitle: `${run.period.year}-${String(run.period.month).padStart(2, "0")} · Run #${run.runNumber} (${run.status})`,
        columns: [{ key: "no", label: "Emp No" }, { key: "name", label: "Name" }, { key: "department", label: "Department" }, { key: "basic", label: "Basic", type: "money" }, { key: "gross", label: "Gross", type: "money" }, { key: "epf", label: "EPF (EE)", type: "money" }, { key: "socso", label: "SOCSO (EE)", type: "money" }, { key: "eis", label: "EIS (EE)", type: "money" }, { key: "pcb", label: "PCB", type: "money" }, { key: "deductions", label: "Total Ded.", type: "money" }, { key: "net", label: "Net Pay", type: "money" }, { key: "employerEpf", label: "EPF (ER)", type: "money" }, { key: "employerSocso", label: "SOCSO (ER)", type: "money" }, { key: "employerEis", label: "EIS (ER)", type: "money" }],
        rows,
        totals: { basic: sum("basic"), gross: sum("gross"), epf: sum("epf"), socso: sum("socso"), eis: sum("eis"), pcb: sum("pcb"), deductions: sum("deductions"), net: sum("net"), employerEpf: sum("employerEpf"), employerSocso: sum("employerSocso"), employerEis: sum("employerEis") },
      };
    }
    case "statutory": {
      if (!f.periodId) return { title: def.title, subtitle: "Select a payroll period", columns: [], rows: [] };
      const r = await contributionReport(ctx, f.periodId);
      if (!r.run) return { title: def.title, subtitle: "No finalised payroll for this period", columns: [], rows: [] };
      const rows = r.rows.map((x) => ({ ...x, icLast4: x.icLast4 ? `••••${x.icLast4}` : "—" }));
      const sum = (k: string) => Math.round(rows.reduce((a, row) => a + Number((row as Record<string, unknown>)[k] ?? 0), 0) * 100) / 100;
      return {
        title: def.title,
        subtitle: `${r.run.period.year}-${String(r.run.period.month).padStart(2, "0")} — prepared for submission; filing is performed by the employer on the official portals`,
        columns: [{ key: "employeeNo", label: "Emp No" }, { key: "name", label: "Name" }, { key: "icLast4", label: "IC" }, { key: "epfNumber", label: "EPF No" }, { key: "socsoNumber", label: "SOCSO No" }, { key: "epfWage", label: "EPF Wage", type: "money" }, { key: "employeeEpf", label: "EPF EE", type: "money" }, { key: "employerEpf", label: "EPF ER", type: "money" }, { key: "socsoWage", label: "SOCSO Wage", type: "money" }, { key: "employeeSocso", label: "SOCSO EE", type: "money" }, { key: "employerSocso", label: "SOCSO ER", type: "money" }, { key: "employeeEis", label: "EIS EE", type: "money" }, { key: "employerEis", label: "EIS ER", type: "money" }, { key: "pcb", label: "PCB", type: "money" }, { key: "zakat", label: "Zakat", type: "money" }],
        rows,
        totals: { employeeEpf: sum("employeeEpf"), employerEpf: sum("employerEpf"), employeeSocso: sum("employeeSocso"), employerSocso: sum("employerSocso"), employeeEis: sum("employeeEis"), employerEis: sum("employerEis"), pcb: sum("pcb"), zakat: sum("zakat") },
      };
    }
    case "annual-remuneration": {
      const data = await annualRemuneration(ctx, f.year);
      const rows = data.map((d) => ({ no: d.employee.employeeNo, name: name(d.employee), taxNo: d.employee.taxNumberLast4 ? `••••${d.employee.taxNumberLast4}` : "—", months: d.months, basic: round2(d.basic), allowances: round2(d.allowances), overtime: round2(d.overtime), bonus: round2(d.bonus), gross: round2(d.gross), epf: round2(d.epf), socso: round2(d.socso), eis: round2(d.eis), pcb: round2(d.pcb), zakat: round2(d.zakat) }));
      return {
        title: def.title,
        subtitle: `Year ${f.year} — figures from approved/paid/locked payroll. Verify before issuing EA Forms or submitting C.P.8D via e-Data Praisi / MyTax.`,
        columns: [{ key: "no", label: "Emp No" }, { key: "name", label: "Name" }, { key: "taxNo", label: "Tax No" }, { key: "months", label: "Months", type: "number" }, { key: "basic", label: "Salary", type: "money" }, { key: "allowances", label: "Allowances", type: "money" }, { key: "overtime", label: "Overtime", type: "money" }, { key: "bonus", label: "Bonus/Incentive", type: "money" }, { key: "gross", label: "Gross", type: "money" }, { key: "epf", label: "EPF (EE)", type: "money" }, { key: "socso", label: "SOCSO (EE)", type: "money" }, { key: "eis", label: "EIS (EE)", type: "money" }, { key: "pcb", label: "PCB", type: "money" }, { key: "zakat", label: "Zakat", type: "money" }],
        rows,
      };
    }
    case "recruitment": {
      const apps = await db.application.findMany({
        where: { appliedAt: { gte: new Date(`${f.from}T00:00:00+08:00`), lte: new Date(`${f.to}T23:59:59+08:00`) }, vacancy: { ...(f.departmentId ? { departmentId: f.departmentId } : {}), ...(access.kind === "team" ? { hiringManagerId: ctx.employeeId ?? "00000000-0000-0000-0000-000000000000" } : {}) } },
        include: { candidate: true, vacancy: { include: { department: true } } },
        orderBy: { appliedAt: "asc" },
      });
      return {
        title: def.title,
        subtitle: `${range} — ${apps.length} application(s)`,
        columns: [{ key: "vacancy", label: "Vacancy" }, { key: "department", label: "Department" }, { key: "candidate", label: "Candidate" }, { key: "source", label: "Source" }, { key: "applied", label: "Applied", type: "date" }, { key: "stage", label: "Stage" }, { key: "rating", label: "Rating", type: "number" }],
        rows: apps.map((a) => ({ vacancy: `${a.vacancy.code} ${a.vacancy.title}`, department: a.vacancy.department.name, candidate: `${a.candidate.firstName} ${a.candidate.lastName}`, source: a.candidate.source ?? "—", applied: a.appliedAt.toISOString().slice(0, 10), stage: a.stage, rating: a.rating })),
      };
    }
    case "performance": {
      const cycle = f.cycleId ? await db.performanceCycle.findUnique({ where: { id: f.cycleId } }) : await db.performanceCycle.findFirst({ orderBy: { startDate: "desc" } });
      if (!cycle) return { title: def.title, subtitle: "No review cycles", columns: [], rows: [] };
      const reviews = await db.performanceReview.findMany({ where: { cycleId: cycle.id, employee: empWhere }, include: { employee: { include: { department: true } }, reviewer: true }, orderBy: { employee: { employeeNo: "asc" } } });
      return {
        title: def.title,
        subtitle: cycle.name,
        columns: [{ key: "no", label: "Emp No" }, { key: "name", label: "Name" }, { key: "department", label: "Department" }, { key: "reviewer", label: "Reviewer" }, { key: "status", label: "Status" }, { key: "score", label: "Score", type: "number" }, { key: "rating", label: "Rating" }],
        rows: reviews.map((r) => ({ no: r.employee.employeeNo, name: name(r.employee), department: r.employee.department?.name ?? "—", reviewer: r.reviewer ? name(r.reviewer) : "—", status: r.status, score: r.overallScore ? Number(r.overallScore) : null, rating: r.overallRating ?? "—" })),
      };
    }
    case "training": {
      const enr = await db.trainingEnrollment.findMany({ where: { employee: empWhere, programme: { startDate: { lte: toDbDate(f.to) }, endDate: { gte: toDbDate(f.from) } } }, include: { employee: true, programme: true }, orderBy: { programme: { startDate: "asc" } } });
      return {
        title: def.title,
        subtitle: `${range} — ${enr.length} enrolment(s)`,
        columns: [{ key: "no", label: "Emp No" }, { key: "name", label: "Name" }, { key: "programme", label: "Programme" }, { key: "start", label: "Start", type: "date" }, { key: "hours", label: "Hours", type: "number" }, { key: "status", label: "Status" }, { key: "score", label: "Score", type: "number" }],
        rows: enr.map((e) => ({ no: e.employee.employeeNo, name: name(e.employee), programme: `${e.programme.code} ${e.programme.title}`, start: fromDbDate(e.programme.startDate), hours: Number(e.programme.durationHours), status: e.status, score: e.score })),
        totals: { hours: enr.filter((e) => e.status === "COMPLETED").reduce((a, e) => a + Number(e.programme.durationHours), 0) },
      };
    }
  }
  throw new NotFoundError("Report");
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
