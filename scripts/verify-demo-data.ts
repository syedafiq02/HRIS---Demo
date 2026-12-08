/**
 * Read-only validation of the demo dataset (npm run db:verify). Exits non-zero on any failure.
 * Checks headcount, organisation structure, accounts and permissions, scope, reporting lines,
 * shifts and the links between attendance, leave and payroll. Never writes to the database.
 */
import "dotenv/config";
import { db } from "../src/lib/db";
import { can, loadAuthContext } from "../src/server/auth/context";
import { managedEmployeeIds } from "../src/server/auth/scope";
import { listEmployees, getEmployeeProfile } from "../src/server/services/employees";
import { myPayslips } from "../src/server/services/payroll";
import { adminOverview, headcountByDepartment, hrKpis, managerOverview } from "../src/server/services/analytics";
import { addDaysISO, todayISO } from "../src/lib/time";
import { DEPARTMENTS, DOMAIN, POSITIONS } from "../prisma/seed/workforce";

const ACTIVE = ["ACTIVE", "PROBATION", "ON_LEAVE"] as const;
const results: { name: string; ok: boolean; detail: string }[] = [];
const check = (name: string, ok: boolean, detail = "") => results.push({ name, ok, detail });

async function ctxFor(email: string) {
  const u = await db.user.findUniqueOrThrow({ where: { email } });
  return loadAuthContext(u.id);
}

async function main() {
  // 1. Headcount
  const active = await db.employee.count({ where: { deletedAt: null, status: { in: [...ACTIVE] } } });
  const historical = await db.employee.count({ where: { status: { in: ["RESIGNED", "TERMINATED"] } } });
  check("1. Exactly 185 active employees", active === 185, `${active} active, ${historical} historical (excluded)`);

  // 2. Departments & 3. per-department counts
  const depts = await db.department.findMany({ include: { _count: { select: { employees: { where: { deletedAt: null, status: { in: [...ACTIVE] } } } } } } });
  check("2. All 15 departments exist", DEPARTMENTS.every((d) => depts.some((x) => x.code === d.code)) && depts.length === 15, `${depts.length} departments`);
  const mismatched = DEPARTMENTS.filter((d) => depts.find((x) => x.code === d.code)?._count.employees !== d.target);
  check("3a. Department headcounts match targets", mismatched.length === 0, mismatched.map((d) => d.code).join(", ") || DEPARTMENTS.map((d) => `${d.code} ${d.target}`).join(" · "));
  const posCounts = await db.employee.groupBy({ by: ["positionId"], where: { deletedAt: null, status: { in: [...ACTIVE] } }, _count: true });
  const positions = await db.position.findMany();
  const badPos = POSITIONS.filter((p) => (posCounts.find((c) => c.positionId === positions.find((x) => x.code === p.code)?.id)?._count ?? 0) !== p.count);
  check("3b. Position counts match the structure", badPos.length === 0, badPos.map((p) => p.code).join(", ") || `${POSITIONS.length} positions`);
  const noHead = depts.filter((d) => !d.headId);
  check("3c. Every department has a head", noHead.length === 0, noHead.map((d) => d.code).join(", "));

  // 4. Demo accounts
  const demo = { superAdmin: `admin@${DOMAIN}`, hrAdmin: `hr.admin@${DOMAIN}`, hrExec: `hr.exec@${DOMAIN}`, manager: `manager@${DOMAIN}`, employee: `employee@${DOMAIN}` };
  const expectRole = { superAdmin: "SUPER_ADMIN", hrAdmin: "HR_ADMIN", hrExec: "HR_EXECUTIVE", manager: "MANAGER", employee: "EMPLOYEE" } as const;
  const ctx = Object.fromEntries(await Promise.all(Object.entries(demo).map(async ([k, e]) => [k, await ctxFor(e)]))) as Record<keyof typeof demo, Awaited<ReturnType<typeof ctxFor>>>;
  const roleOk = (Object.keys(demo) as (keyof typeof demo)[]).every((k) => ctx[k].roles.length === 1 && ctx[k].roles[0] === expectRole[k] && ctx[k].employeeId);
  check("4. Five demo accounts sign in with the expected role", roleOk, Object.entries(demo).map(([k, e]) => `${e}=${ctx[k as keyof typeof demo].roles.join("+")}`).join(", "));

  // 5. HR Admin vs HR Executive
  const hrOnly = ["payroll.approve", "payroll.configure", "salary.manage", "employee.lifecycle", "employee.sensitive.view", "org.manage", "leave.configure", "attendance.configure", "performance.manage"] as const;
  const shared = ["employee.view.all", "employee.update", "attendance.manage", "leave.approve.hr", "payroll.process", "recruitment.manage", "training.manage"] as const;
  const exec = ctx.hrExec;
  const ok5 = hrOnly.every((p) => can(ctx.hrAdmin, p) && !can(exec, p)) && shared.every((p) => can(exec, p)) && !can(exec, "role.manage") && !can(exec, "settings.manage");
  check("5. HR Executive has operational, not administrative, permissions", ok5, `HR Admin ${ctx.hrAdmin.permissions.size} perms · HR Executive ${exec.permissions.size} perms · withheld: ${hrOnly.filter((p) => !can(exec, p)).length}/${hrOnly.length}`);

  // 6. Manager scope
  const team = await managedEmployeeIds(ctx.manager.employeeId!);
  const mgrList = await listEmployees(ctx.manager, { page: 1, pageSize: 200 } as never);
  const prod = await db.department.findUniqueOrThrow({ where: { code: "PROD" } });
  const outside = await db.employee.count({ where: { id: { in: team }, departmentId: { not: prod.id } } });
  const finEmp = await db.employee.findFirstOrThrow({ where: { department: { code: "FIN" } } });
  const blocked = await getEmployeeProfile(ctx.manager, finEmp.id).then(() => false, () => true);
  check("6. Manager sees only their team", outside === 0 && blocked && mgrList.total === team.length, `${team.length} in scope (Production), list returns ${mgrList.total}, other departments blocked: ${blocked}`);

  // 7. Employee self-access
  const empList = await listEmployees(ctx.employee, { page: 1, pageSize: 50 } as never).catch(() => ({ total: -1 }));
  const otherBlocked = await getEmployeeProfile(ctx.employee, finEmp.id).then(() => false, () => true);
  const ownSlips = await myPayslips(ctx.employee);
  check("7. Employee sees only their own records", otherBlocked && empList.total <= 0 && ownSlips.length > 0, `directory ${empList.total < 0 ? "forbidden" : `${empList.total} rows`}, other profile blocked: ${otherBlocked}, own payslips: ${ownSlips.length}`);

  // 8. Reporting structure
  const all = await db.employee.findMany({ where: { deletedAt: null }, select: { id: true, managerId: true, status: true } });
  const byId = new Map(all.map((e) => [e.id, e]));
  let cycles = 0, dangling = 0, inactiveMgr = 0;
  for (const e of all) {
    if (e.managerId && !byId.has(e.managerId)) dangling++;
    if (e.managerId && ACTIVE.includes(e.status as never) && !ACTIVE.includes(byId.get(e.managerId)?.status as never)) inactiveMgr++;
    const seen = new Set<string>();
    for (let cur = e.managerId; cur; cur = byId.get(cur)?.managerId ?? null) {
      if (cur === e.id || seen.has(cur)) { cycles++; break; }
      seen.add(cur);
    }
  }
  const roots = all.filter((e) => ACTIVE.includes(e.status as never) && !e.managerId).length;
  check("8. Reporting lines valid (no cycles, single top)", cycles === 0 && dangling === 0 && inactiveMgr === 0 && roots === 1, `cycles ${cycles}, dangling ${dangling}, active under inactive manager ${inactiveMgr}, top-level ${roots}`);

  // 9. Shifts
  const shifts = await db.shift.findMany();
  const want: Record<string, [string, string]> = { DAY: ["08:00", "17:00"], EVENING: ["16:00", "00:00"], NIGHT: ["00:00", "08:00"], OFFICE: ["09:00", "18:00"] };
  const shiftOk = Object.entries(want).every(([c, [s, e]]) => shifts.some((x) => x.code === c && x.startTime === s && x.endTime === e));
  const noSchedule = await db.employee.count({ where: { status: { in: [...ACTIVE] }, workScheduleId: null } });
  const today = todayISO();
  const rotAssign = await db.shiftAssignment.groupBy({ by: ["shiftId"], where: { workDate: { gte: new Date(`${today}T00:00:00Z`), lte: new Date(`${addDaysISO(today, 6)}T00:00:00Z`) } }, _count: true });
  check("9. Shift configuration & assignments", shiftOk && noSchedule === 0 && rotAssign.length >= 3, `${shifts.length} shifts, ${await db.workSchedule.count()} schedules, rotation shifts in next 7 days: ${rotAssign.map((r) => `${shifts.find((s) => s.id === r.shiftId)?.code}×${r._count}`).join(" ")}`);

  // 10. Attendance ↔ employees/leave
  const attEmp = await db.attendanceRecord.groupBy({ by: ["employeeId"], where: { workDate: { lt: new Date(`${today}T00:00:00Z`) } } });
  const span = await db.attendanceRecord.aggregate({ _min: { workDate: true }, _max: { workDate: true } });
  const days = Math.round((span._max.workDate!.getTime() - span._min.workDate!.getTime()) / 86_400_000);
  const attStatus = await db.attendanceRecord.groupBy({ by: ["status"], _count: true });
  const onLeaveNoReq = await db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) n FROM attendance_records a WHERE a.status='ON_LEAVE' AND NOT EXISTS (SELECT 1 FROM leave_requests l WHERE l.employee_id=a.employee_id AND l.status='APPROVED' AND a.work_date BETWEEN l.start_date AND l.end_date)`;
  const corrections = await db.attendanceAdjustment.groupBy({ by: ["status"], _count: true });
  check("10. Attendance covers ≥30 days for all active staff and ties to leave", days >= 30 && attEmp.length >= 185 && Number(onLeaveNoReq[0].n) === 0, `${days} days, ${attEmp.length} employees, ${attStatus.map((s) => `${s.status} ${s._count}`).join(", ")}; corrections ${corrections.map((c) => `${c.status} ${c._count}`).join(", ")}; orphan ON_LEAVE days ${onLeaveNoReq[0].n}`);

  // 11. Leave
  const leave = await db.leaveRequest.groupBy({ by: ["status"], _count: true });
  const balances = await db.leaveBalance.count({ where: { year: Number(today.slice(0, 4)) } });
  const approvedNoTrail = await db.leaveRequest.count({ where: { status: "APPROVED", approvals: { none: {} } } });
  const ls = Object.fromEntries(leave.map((l) => [l.status, l._count]));
  check("11. Leave balances and requests (approved/pending/rejected)", balances > 0 && ls.APPROVED > 0 && ls.REJECTED > 0 && (ls.PENDING_MANAGER ?? 0) + (ls.PENDING_HR ?? 0) > 0 && approvedNoTrail === 0, `${balances} balances; ${leave.map((l) => `${l.status} ${l._count}`).join(", ")}; approved without approval record: ${approvedNoTrail}`);

  // 12. Payroll
  const runs = await db.payrollRun.findMany({ include: { period: true, _count: { select: { items: true } } }, orderBy: [{ period: { year: "asc" } }, { period: { month: "asc" } }] });
  const last3 = runs.slice(-3);
  const unverified = await db.statutoryRuleVersion.count({ where: { isVerified: false } });
  const eligible = await Promise.all(last3.map((r) => { const s = new Date(Date.UTC(r.period.year, r.period.month - 1, 1)); const e = new Date(Date.UTC(r.period.year, r.period.month, 0)); return db.employee.count({ where: { deletedAt: null, joinDate: { lte: e }, OR: [{ exitDate: null }, { exitDate: { gte: s } }] } }); }));
  const slips = await Promise.all(last3.map((r) => db.payslip.count({ where: { payrollItem: { runId: r.id } } })));
  check("12. ≥3 payroll periods with payslips", last3.length === 3 && last3.every((r, i) => r._count.items === eligible[i] && slips[i] === r._count.items), `${runs.length} runs; last three: ${last3.map((r) => `${r.period.year}-${String(r.period.month).padStart(2, "0")} ${r.status} (${r._count.items}/${eligible[last3.indexOf(r)]} on payroll, ${slips[last3.indexOf(r)]} payslips)`).join(", ")}; ${unverified} statutory rule versions flagged unverified (demo calculations)`);

  // 13. Other modules
  const mod = {
    vacancies: await db.jobVacancy.count(), applications: await db.application.count(), offers: await db.jobOffer.count(), hired: await db.application.count({ where: { stage: "HIRED", hiredEmployeeId: { not: null } } }),
    cycles: await db.performanceCycle.count(), reviews: await db.performanceReview.count(), goals: await db.performanceGoal.count(),
    programmes: await db.trainingProgramme.count(), enrolments: await db.trainingEnrollment.count(), certificates: await db.trainingCertificate.count(),
    overtime: await db.overtimeRecord.count(), separations: await db.separation.count(), announcements: await db.announcement.count(),
  };
  check("13. Recruitment, performance, training populated", Object.values(mod).every((n) => n > 0), Object.entries(mod).map(([k, v]) => `${k} ${v}`).join(", "));

  // 14. Dashboards read the real data
  const kpi = await hrKpis({ from: addDaysISO(today, -30), to: today });
  const hc = await headcountByDepartment();
  const admin = await adminOverview();
  const mo = await managerOverview(ctx.manager);
  const hcTotal = hc.reduce((a, r) => a + r.count, 0);
  check("14. Dashboard analytics reflect the dataset", kpi.active === 185 && hcTotal === 185 && !!kpi.payroll && kpi.attendanceRate !== null, `active ${kpi.active}, headcount by dept total ${hcTotal}, attendance rate ${kpi.attendanceRate}%, last payroll ${kpi.payroll?.period}, pending leave ${kpi.pendingLeave}; admin overview keys ${Object.keys(admin).length}; manager overview keys ${Object.keys(mo).length}`);

  // 15. Uniqueness
  const dupNo = await db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) n FROM (SELECT employee_no FROM employees GROUP BY employee_no HAVING COUNT(*)>1) x`;
  const dupMail = await db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) n FROM (SELECT lower(email) FROM users GROUP BY lower(email) HAVING COUNT(*)>1) x`;
  const dupWork = await db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) n FROM (SELECT lower(work_email) FROM employees WHERE work_email IS NOT NULL GROUP BY lower(work_email) HAVING COUNT(*)>1) x`;
  const dupIc = await db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) n FROM (SELECT ic_number_hash FROM employees WHERE ic_number_hash IS NOT NULL GROUP BY ic_number_hash HAVING COUNT(*)>1) x`;
  const badNo = await db.employee.count({ where: { NOT: { employeeNo: { startsWith: "TTR-EMP-" } } } });
  const n = (r: { n: bigint }[]) => Number(r[0].n);
  check("15. No duplicate employee numbers, emails or IC numbers", n(dupNo) + n(dupMail) + n(dupWork) + n(dupIc) + badNo === 0, `dup employeeNo ${n(dupNo)}, dup login ${n(dupMail)}, dup work email ${n(dupWork)}, dup IC ${n(dupIc)}, non TTR-EMP numbers ${badNo}`);

  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail ? `\n      ${r.detail}` : ""}`);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
    // Exit explicitly (see prisma/seed.ts): avoids a native libSQL crash on Windows at shutdown.
    process.exit(process.exitCode ?? 0);
  });
