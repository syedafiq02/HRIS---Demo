/**
 * DEVELOPMENT / DEMO SEED — never run in production (use prisma/bootstrap.ts there).
 *
 * Builds the TTraders Resources manufacturing demo: 15 departments, 185 active employees
 * (+ historical leavers), factory shifts and rotations, and interconnected attendance, leave,
 * payroll, recruitment, performance and training records. Workflow records are created through
 * the real service layer wherever practical, so approvals, balances, payslips and audit trails
 * behave exactly as they do for live users.
 *
 * All people, identifiers and accounts are fictional (see prisma/seed/workforce.ts).
 * Statutory payroll figures are DEMO CALCULATIONS using unverified rule versions.
 *
 * Usage:  npm run db:seed            (development database; resets demo data and reseeds)
 *         npm run db:seed -- --force (also when the database holds non-demo user accounts)
 *
 * Idempotency: the seed always rebuilds the dataset from scratch from fixed inputs and a
 * deterministic PRNG, so every run yields the same records — never duplicates.
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { db } from "../src/lib/db";
import type { Prisma, Shift } from "../src/generated/prisma/client";
import { blindIndex, encryptString, last4 } from "../src/lib/crypto";
import { addDaysISO, isoWeekday, type ISODate, monthBounds, todayISO, toDbDate, zonedInstant } from "../src/lib/time";
import { loadAuthContext, type AuthContext } from "../src/server/auth/context";
import { hashPassword } from "../src/server/auth/password";
import { computeAttendance, overtimeMultiplier, scheduledWindow } from "../src/server/attendance-calc";
import { HOLIDAYS, seedHolidays, seedReference } from "./seed/reference";
import { buildWorkforce, DEPARTMENTS, DOMAIN, ON_LEAVE_SLOTS, POSITIONS, ROTATIONS, rotationShiftCode, type Person } from "./seed/workforce";
import { applyLeave, cancelLeave, decideLeave, ensureBalance } from "../src/server/services/leave";
import { approveRun, createRun, lockPayrollRun, markRunPaid, openPeriod, saveVariableItem, saveYtdOpening, submitRun } from "../src/server/services/payroll";
import { applyToVacancy, createOffer, moveStage, saveCandidate, saveVacancy, scheduleInterview, setOfferStatus, submitFeedback } from "../src/server/services/recruitment";
import { activateCycle, closeCycle, acknowledgeReview, COMPETENCIES, ratingLabel, reviewCriteria, saveCycle, saveGoal, submitManagerReview, submitSelfAssessment, weightedScore } from "../src/server/services/performance";
import { addCertificate, addSession, assignParticipants, completeEnrollment, markSessionAttendance, saveProgramme, selfRegister } from "../src/server/services/training";
import { saveAnnouncement } from "../src/server/services/admin";
import { decideOvertime, hrAdjustAttendance, requestCorrection, requestOvertime, reviewCorrection } from "../src/server/services/attendance";

export const DEMO_PASSWORD = "PeopleHub@2026";

// Deterministic PRNG (independent of the workforce generator's own PRNG).
let seedState = 20261207;
function rand() {
  seedState = (Math.imul(seedState, 1664525) + 1013904223) >>> 0;
  return seedState / 4294967296;
}
const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rand() * arr.length)];
const randInt = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const pad = (n: number, w = 2) => String(n).padStart(w, "0");

// ───────────────────────────── Safety ─────────────────────────────

async function assertSafeToReset() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to load demo data in production. Use `npm run db:bootstrap`.");
  const force = process.argv.includes("--force") || process.env.SEED_FORCE_RESET === "true";
  if (force || process.env.NODE_ENV === "test") return;
  const realUsers = await db.user.count({ where: { isDemo: false } }).catch(() => 0);
  if (realUsers > 0) {
    throw new Error(
      `Refusing to reset: this database contains ${realUsers} non-demo user account(s), so it may hold real data.\n` +
        "The demo seed replaces ALL data. If this is a disposable development database, run `npm run db:seed -- --force`.",
    );
  }
}

async function reset() {
  await db.$transaction(
    async (tx) => {
      // Foreign keys are checked at commit, when every table is empty, so delete order doesn't matter.
      await tx.$executeRawUnsafe("PRAGMA defer_foreign_keys = ON");
      const tables = await tx.$queryRaw<{ name: string }[]>`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '_prisma_migrations'`;
      // The audit log is append-only (triggers). Lift that for the reset only; restored below in the same transaction.
      const auditTriggers = await tx.$queryRaw<{ name: string; sql: string }[]>`SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'audit_logs'`;
      for (const t of auditTriggers) await tx.$executeRawUnsafe(`DROP TRIGGER "${t.name}"`);
      await tx.$executeRawUnsafe(`DELETE FROM "audit_logs"`);
      for (const t of tables) if (t.name !== "audit_logs") await tx.$executeRawUnsafe(`DELETE FROM "${t.name}"`);
      for (const t of auditTriggers) await tx.$executeRawUnsafe(t.sql);
    },
    { timeout: 120_000 },
  );
}

async function chunked<T>(rows: T[], size: number, fn: (chunk: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += size) await fn(rows.slice(i, i + size));
}

// ───────────────────────────── Main ─────────────────────────────

async function main() {
  await assertSafeToReset();
  const t0 = Date.now();
  const today = todayISO();
  const year = Number(today.slice(0, 4));
  const curMonth = Number(today.slice(5, 7));

  // Three most recent completed months are the "live" payroll window; attendance covers them.
  const payrollMonths: { year: number; month: number }[] = [];
  for (let k = 3; k >= 1; k--) {
    const d = new Date(Date.UTC(year, curMonth - 1 - k, 1));
    payrollMonths.push({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 });
  }
  const [m0, m1] = payrollMonths.map((p) => monthBounds(p.year, p.month));
  const windowStart = m0.start;

  console.log("› Resetting database…");
  await reset();
  console.log("› Reference data…");
  await seedReference();
  await seedHolidays();
  // Allow historical demo leave to be entered through the real service during seeding.
  await db.systemSetting.update({ where: { key: "leave" }, data: { value: { allowBackdatedDays: 60, autoAllocateOnNewYear: true } } });

  await db.company.updateMany({
    data: {
      registrationNo: "202001099999 (DEMO)",
      tagline: "Precision components, made in Malaysia.",
      email: `hello@${DOMAIN}`,
      phone: "+60 3-0000 0000",
      website: "https://ttraders.example",
      addressLine1: "Lot 88, Jalan Contoh Industri 2",
      addressLine2: "Kawasan Perindustrian Demo",
      city: "Shah Alam",
      state: "Selangor",
      postcode: "40000",
      epfEmployerNo: "000000000 (DEMO)",
      socsoEmployerNo: "E0000000000X (DEMO)",
      taxEmployerNo: "E 0000000000 (DEMO)",
    },
  });

  // ── Organisation
  console.log("› Departments & positions…");
  const deptId = new Map<string, string>();
  for (const d of DEPARTMENTS) deptId.set(d.code, (await db.department.create({ data: { code: d.code, name: d.name, description: d.description } })).id);
  const posId = new Map<string, string>();
  for (const p of POSITIONS) {
    const ot = p.level === "HEAD" || p.level === "EXEC" ? "Not overtime-eligible (managerial)." : "Overtime-eligible when basic salary ≤ RM4,000 (Employment Act 1955, First Schedule).";
    posId.set(p.code, (await db.position.create({ data: { code: p.code, title: p.title, grade: p.grade, departmentId: deptId.get(p.dept), description: `${p.title}, ${DEPARTMENTS.find((d) => d.code === p.dept)!.name}. ${ot}` } })).id);
  }
  const schedules = new Map((await db.workSchedule.findMany()).map((s) => [s.code, s.id]));
  const shifts = await db.shift.findMany();
  const shiftByCode = new Map(shifts.map((s) => [s.code, s]));
  const scheduleDays = await db.workScheduleDay.findMany();
  const holidaySet = new Set(HOLIDAYS.map((h) => h.date));

  // ── Workforce
  console.log("› Employees, accounts & reporting lines…");
  const wf = buildWorkforce(today, m1.end);
  const people = wf.people;
  const active = people.filter((p) => !p.isHistorical);
  const persona = (k: string) => people.find((p) => p.persona === k)!;
  const empId = new Map<string, string>(); // person.key → employee id
  const userId = new Map<string, string>(); // person.key → user id
  const byEmpId = new Map<string, Person>();
  const ordered = [...people].sort((a, b) => a.join.localeCompare(b.join) || a.key.localeCompare(b.key));
  ordered.forEach((p) => {
    const id = randomUUID();
    empId.set(p.key, id);
    userId.set(p.key, randomUUID());
    byEmpId.set(id, p);
  });
  const deptName = (code: string) => DEPARTMENTS.find((d) => d.code === code)!.name;
  const posTitle = (code: string) => POSITIONS.find((p) => p.code === code)!.title;
  const fullName = (p: Person) => `${p.first} ${p.last}`;

  await db.employee.createMany({
    data: ordered.map((p, i) => ({
      id: empId.get(p.key)!,
      employeeNo: `TTR-EMP-${pad(i + 1, 4)}`,
      firstName: p.first,
      lastName: p.last,
      gender: p.gender,
      dateOfBirth: toDbDate(p.dob),
      nationality: p.nationality,
      citizenship: p.citizenship,
      maritalStatus: p.marital,
      spouseWorking: p.spouseWorking,
      childrenCount: p.children,
      icNumberEnc: p.icNumber ? encryptString(p.icNumber) : null,
      icNumberHash: p.icNumber ? blindIndex(p.icNumber) : null,
      icNumberLast4: p.icNumber ? last4(p.icNumber) : null,
      passportNoEnc: p.passportNo ? encryptString(p.passportNo) : null,
      passportLast4: p.passportNo ? last4(p.passportNo) : null,
      taxNumberEnc: encryptString(p.taxNumber),
      taxNumberLast4: last4(p.taxNumber),
      taxResident: p.citizenship !== "NON_CITIZEN" || p.join < `${year - 1}-07-01`,
      epfNumber: p.epfNumber,
      socsoNumber: p.socsoNumber,
      workEmail: p.email,
      personalEmail: p.personalEmail,
      phone: p.phone,
      addressLine1: p.address.line1,
      addressLine2: p.address.line2,
      city: p.address.city,
      state: p.address.state,
      postcode: p.address.postcode,
      departmentId: deptId.get(p.dept),
      positionId: posId.get(p.pos),
      workScheduleId: schedules.get(p.schedule),
      employmentType: p.type,
      status: p.status,
      joinDate: toDbDate(p.join),
      probationEndDate: toDbDate(p.probationEnd),
      confirmationDate: p.confirmed ? toDbDate(p.confirmed) : null,
      contractEndDate: p.contractEnd ? toDbDate(p.contractEnd) : null,
      exitDate: p.exit ? toDbDate(p.exit.date) : null,
      zakatMonthly: p.zakat.toFixed(2),
    })),
  });
  // Reporting lines (grouped updates) and department heads
  const reportsTo = new Map<string, string[]>();
  for (const p of people) if (p.managerKey) reportsTo.set(p.managerKey, [...(reportsTo.get(p.managerKey) ?? []), empId.get(p.key)!]);
  for (const [mgrKey, ids] of reportsTo) await db.employee.updateMany({ where: { id: { in: ids } }, data: { managerId: empId.get(mgrKey) } });
  for (const d of DEPARTMENTS) {
    const head = active.find((p) => p.dept === d.code && (p.level === "HEAD" || (d.code === "MGMT" && p.pos === "MG-GM")))!;
    await db.department.update({ where: { code: d.code }, data: { headId: empId.get(head.key) } });
  }

  await db.employeeEmergencyContact.createMany({ data: people.map((p) => ({ employeeId: empId.get(p.key)!, name: p.emergency.name, relationship: p.emergency.relationship, phone: p.emergency.phone })) });
  await db.employeeBankAccount.createMany({ data: people.map((p) => ({ employeeId: empId.get(p.key)!, bankName: p.bank.name, accountNoEnc: encryptString(p.bank.accountNo), accountLast4: p.bank.accountNo.slice(-4), accountHolder: fullName(p).toUpperCase() })) });

  // Employment history
  const records: Prisma.EmploymentRecordCreateManyInput[] = [];
  for (const p of people) {
    const mgr = p.managerKey ? wf.byKey.get(p.managerKey)! : null;
    const id = empId.get(p.key)!;
    records.push({ employeeId: id, effectiveDate: toDbDate(p.join), changeType: "HIRE", departmentName: deptName(p.dept), positionTitle: posTitle(p.pos), managerName: mgr ? fullName(mgr) : null, employmentType: p.type, status: "PROBATION", remarks: p.team ? `New hire — assigned to ${p.team}` : "New hire" });
    if (p.confirmed) records.push({ employeeId: id, effectiveDate: toDbDate(p.confirmed), changeType: "CONFIRMATION", status: "ACTIVE", remarks: "Confirmed after probation" });
    if (p.type === "CONTRACT" && p.contractEnd && p.citizenship === "NON_CITIZEN" && p.join < `${year - 2}-12-31`) records.push({ employeeId: id, effectiveDate: toDbDate(addDaysISO(p.join, 730)), changeType: "CONTRACT_RENEWAL", employmentType: "CONTRACT", remarks: "Work permit (PLKS) and contract renewed" });
    if (p.status === "ON_LEAVE") records.push({ employeeId: id, effectiveDate: toDbDate(addDaysISO(today, ON_LEAVE_SLOTS[p.key] === "MAT" ? -77 : -12)), changeType: "STATUS_CHANGE", status: "ON_LEAVE", remarks: ON_LEAVE_SLOTS[p.key] === "MAT" ? "Maternity leave (98 days)" : "Extended hospitalisation leave" });
    if (p.exit) records.push({ employeeId: id, effectiveDate: toDbDate(p.exit.date), changeType: p.exit.type === "TERMINATION" ? "TERMINATION" : "RESIGNATION", status: p.status, remarks: `${p.exit.type.replace("_", " ")}: ${p.exit.reason}` });
  }
  await db.employmentRecord.createMany({ data: records });
  await db.employeeContract.createMany({
    data: people
      .filter((p) => p.type !== "PERMANENT")
      .map((p) => ({
        employeeId: empId.get(p.key)!,
        contractType: p.type,
        title: p.type === "INTERN" ? "Industrial training (internship)" : p.type === "TEMPORARY" ? "Temporary employment contract" : p.citizenship === "NON_CITIZEN" ? "Foreign worker employment contract (PLKS)" : "Fixed-term employment contract",
        startDate: toDbDate(p.join),
        endDate: p.contractEnd ? toDbDate(p.contractEnd) : null,
        status: p.exit ? (p.exit.type === "CONTRACT_END" ? "EXPIRED" : "TERMINATED") : "ACTIVE",
      })),
  });

  // Salary structures (history for longer-serving staff)
  const components = new Map((await db.salaryComponent.findMany()).map((c) => [c.code, c.id]));
  const structures: Prisma.SalaryStructureCreateManyInput[] = [];
  const structureItems: Prisma.SalaryStructureItemCreateManyInput[] = [];
  for (const p of people) {
    const add = (from: ISODate, to: ISODate | null, basic: number, reason: string) => {
      const id = randomUUID();
      structures.push({ id, employeeId: empId.get(p.key)!, effectiveFrom: toDbDate(from), effectiveTo: to ? toDbDate(to) : null, basicSalary: basic.toFixed(2), reason });
      for (const [code, amount] of p.allowances) structureItems.push({ salaryStructureId: id, componentId: components.get(code)!, amount: amount.toFixed(2) });
    };
    if (p.join < `${year - 1}-01-01` && (!p.exit || p.exit.date >= `${year}-01-01`)) {
      add(p.join, `${year - 1}-12-31`, Math.max(1700, Math.round((p.basic * 0.95) / 10) * 10), "Previous salary");
      add(`${year}-01-01`, null, p.basic, `Annual increment ${year}`);
    } else add(p.join, null, p.basic, "Starting salary");
  }
  await db.salaryStructure.createMany({ data: structures });
  await db.salaryStructureItem.createMany({ data: structureItems });

  // User accounts: every employee can sign in with the demo password; five are the documented demo accounts.
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const roles = new Map((await db.role.findMany()).map((r) => [r.key, r.id]));
  await db.user.createMany({ data: people.map((p) => ({ id: userId.get(p.key)!, email: p.email, name: fullName(p), passwordHash, isDemo: true, isActive: !p.isHistorical, employeeId: empId.get(p.key)! })) });
  await db.userRole.createMany({ data: people.map((p) => ({ userId: userId.get(p.key)!, roleId: roles.get(p.role)! })) });

  // Separations for leavers (completed) and two current notice-period cases.
  const hrm = persona("hrm");
  const hre = persona("hre");
  for (const p of people.filter((x) => x.exit)) {
    await db.separation.create({ data: { employeeId: empId.get(p.key)!, type: p.exit!.type, noticeDate: toDbDate(addDaysISO(p.exit!.date, p.exit!.type === "TERMINATION" ? -14 : -30)), lastWorkingDate: toDbDate(p.exit!.date), reason: p.exit!.reason, status: "COMPLETED", decidedById: userId.get(hrm.key), decidedAt: new Date(`${addDaysISO(p.exit!.date, -25)}T10:00:00+08:00`), exitInterviewNotes: p.exit!.type === "RESIGNATION" ? "Exit interview completed. Feedback shared with department head." : null } });
  }
  const noticeApproved = wf.byKey.get("ENG-PDE#2")!;
  const noticePending = wf.byKey.get("SLS-EXE#3")!;
  await db.separation.create({ data: { employeeId: empId.get(noticeApproved.key)!, type: "RESIGNATION", noticeDate: toDbDate(addDaysISO(today, -10)), lastWorkingDate: toDbDate(addDaysISO(today, 20)), reason: "Accepted a position closer to hometown in Penang", status: "APPROVED", decidedById: userId.get(hrm.key), decidedAt: new Date(`${addDaysISO(today, -8)}T11:00:00+08:00`) } });
  await db.separation.create({ data: { employeeId: empId.get(noticePending.key)!, type: "RESIGNATION", noticeDate: toDbDate(addDaysISO(today, -2)), lastWorkingDate: toDbDate(addDaysISO(today, 28)), reason: "Personal reasons", status: "PENDING" } });
  for (const [i, t] of ["Return laptop, access card and PPE", "Hand over open engineering change requests", "Conduct exit interview", "Settle final pay and leave encashment"].entries()) {
    await db.checklistTask.create({ data: { employeeId: empId.get(noticeApproved.key)!, kind: "OFFBOARDING", title: t, owner: ["IT", "Manager", "HR", "HR"][i], sortOrder: i, dueDate: toDbDate(addDaysISO(today, 20)), completedAt: i === 1 ? new Date() : null } });
  }
  // Onboarding checklists for current probationers
  for (const p of active.filter((x) => x.status === "PROBATION")) {
    const tasks = ["Prepare locker, PPE and access card", "Factory safety induction", "Assign buddy and line orientation", "Set probation goals", "Register EPF/SOCSO/EIS (demo)"];
    for (const [i, t] of tasks.entries()) {
      const due = addDaysISO(p.join, i < 3 ? 1 : 14);
      await db.checklistTask.create({ data: { employeeId: empId.get(p.key)!, kind: "ONBOARDING", title: t, owner: ["Admin", "HSE", "Manager", "Manager", "HR"][i], sortOrder: i, dueDate: toDbDate(due), completedAt: due < today && rand() < 0.85 ? new Date(`${due}T15:00:00+08:00`) : null } });
    }
  }

  const ctxCache = new Map<string, AuthContext>();
  const ctx = async (key: string): Promise<AuthContext> => {
    const uid = userId.get(key)!;
    let c = ctxCache.get(uid);
    if (!c) {
      c = await loadAuthContext(uid, { ip: "127.0.0.1", userAgent: "seed" });
      ctxCache.set(uid, c);
    }
    return c;
  };
  const hrAdmin = await ctx(hrm.key);
  const hrExec = await ctx(hre.key);
  const managerUserOf = (p: Person) => (p.managerKey ? userId.get(p.managerKey)! : null);

  // ── New joiner from another employer: their TP3 figures for the year (Jan–Sep) feed PCB.
  await saveYtdOpening(hrExec, { employeeId: empId.get(persona("qa").key)!, year: 2026, throughMonth: 9, source: "PREVIOUS_EMPLOYER", normalRemuneration: 40500, additionalRemuneration: 4500, epfEmployee: 4950, pcb: 1215.6, zakat: 0, note: "Borang TP3 from previous employer (demo figures)" });

  // ── Shift rotation → per-day shift assignments
  console.log("› Shift rotations…");
  const dayShift = (p: Person, d: ISODate): Shift | null => {
    if (p.rotationOffset !== null && (p.schedule === "PROD_ROT" || p.schedule === "WH_ROT")) {
      if (!ROTATIONS[p.schedule].workDays.includes(isoWeekday(d))) return null;
      return shiftByCode.get(rotationShiftCode(p.schedule, p.rotationOffset, d))!;
    }
    const sd = scheduleDays.find((s) => s.scheduleId === schedules.get(p.schedule) && s.dayOfWeek === isoWeekday(d));
    return sd?.shiftId ? shifts.find((s) => s.id === sd.shiftId)! : null;
  };
  const assignments: Prisma.ShiftAssignmentCreateManyInput[] = [];
  const rotationEnd = addDaysISO(today, 27);
  for (const p of active.filter((x) => x.rotationOffset !== null)) {
    for (let d = windowStart < p.join ? p.join : windowStart; d <= rotationEnd; d = addDaysISO(d, 1)) {
      const s = dayShift(p, d);
      if (s) assignments.push({ employeeId: empId.get(p.key)!, workDate: toDbDate(d), shiftId: s.id, note: `Rotation (${p.schedule === "PROD_ROT" ? "3-shift" : "2-shift"}) — ${s.name}` });
    }
  }
  await chunked(assignments, 2000, (c) => db.shiftAssignment.createMany({ data: c }));

  // ── Leave balances (current year) with carry-forward for longer-serving staff
  console.log("› Leave balances & history…");
  const leaveTypes = new Map((await db.leaveType.findMany()).map((t) => [t.code, t]));
  const balances = new Map<string, { entitled: number; used: number }>(); // `${empId}|${code}`
  for (const p of active) {
    const id = empId.get(p.key)!;
    for (const t of leaveTypes.values()) {
      if (!t.hasBalance || (t.genderRestriction && t.genderRestriction !== p.gender)) continue;
      const b = await ensureBalance(db, id, t.id, year);
      let entitled = Number(b.entitled);
      if (t.code === "AL" && p.join < `${year}-01-01`) {
        const cf = Math.min(5, randInt(0, 10) / 2);
        if (cf > 0) {
          await db.leaveBalance.update({ where: { id: b.id }, data: { carriedForward: cf.toFixed(1) } });
          await db.leaveTransaction.create({ data: { employeeId: id, leaveTypeId: t.id, year, type: "CARRY_FORWARD", days: cf.toFixed(1), note: `Carried forward from ${year - 1}` } });
          entitled += cf;
        }
      }
      balances.set(`${id}|${t.code}`, { entitled, used: 0 });
    }
  }

  // Historical leave (direct records, with full approval trail)
  const leaveDates = new Set<string>(); // `${empId}|${date}` — full days away
  const usedDates = new Map<string, Set<ISODate>>();
  const hrApprover = (p: Person, i: number) => {
    const prefer = i % 3 === 0 ? hre : hrm;
    return userId.get(prefer.key === p.key ? (prefer === hre ? hrm.key : hre.key) : prefer.key)!;
  };
  let leaveSerial = 0;
  async function recordLeave(p: Person, code: string, start: ISODate, end: ISODate, opts: { portion?: "FULL" | "AM" | "PM"; reason: string; outcome?: "APPROVED" | "REJECTED" | "CANCELLED"; afterTheFact?: boolean }) {
    const t = leaveTypes.get(code)!;
    const id = empId.get(p.key)!;
    const portion = opts.portion ?? "FULL";
    const dates: ISODate[] = [];
    for (let d = start; d <= end; d = addDaysISO(d, 1)) {
      const working = !!dayShift(p, d);
      if (!t.countWeekends && !working) continue;
      if (!t.countHolidays && holidaySet.has(d)) continue;
      dates.push(d);
    }
    const days = portion === "FULL" ? dates.length : dates.length ? 0.5 : 0;
    if (!days) return null;
    const outcome = opts.outcome ?? "APPROVED";
    const created = opts.afterTheFact ? `${start}T08:30:00+08:00` : `${addDaysISO(start, -7)}T09:00:00+08:00`;
    const req = await db.leaveRequest.create({
      data: {
        employeeId: id,
        leaveTypeId: t.id,
        startDate: toDbDate(start),
        endDate: toDbDate(end),
        dayPortion: portion,
        days: days.toFixed(1),
        reason: opts.reason,
        status: outcome,
        createdAt: new Date(created),
        ...(outcome === "CANCELLED" ? { cancelReason: "Plans changed", cancelledAt: new Date(`${addDaysISO(start, -3)}T12:00:00+08:00`) } : {}),
      },
    });
    const mgrUser = managerUserOf(p);
    const mgrAt = opts.afterTheFact ? addDaysISO(start, 1) : addDaysISO(start, -5);
    const hrAt = opts.afterTheFact ? addDaysISO(start, 2) : addDaysISO(start, -4);
    if (outcome === "REJECTED") {
      if (mgrUser && t.approvalFlow !== "HR_ONLY") await db.leaveApproval.create({ data: { leaveRequestId: req.id, stage: "MANAGER", approverId: mgrUser, decision: "REJECTED", comment: pick(["Peak production week — please choose another date", "Two team members already on leave that week", "Customer audit scheduled — attendance required"]), decidedAt: new Date(`${mgrAt}T10:00:00+08:00`) } });
      else await db.leaveApproval.create({ data: { leaveRequestId: req.id, stage: "HR", approverId: hrApprover(p, leaveSerial), decision: "REJECTED", comment: "Insufficient supporting details", decidedAt: new Date(`${hrAt}T11:00:00+08:00`) } });
      return req;
    }
    if (outcome === "CANCELLED") return req;
    if (mgrUser && t.approvalFlow !== "HR_ONLY") await db.leaveApproval.create({ data: { leaveRequestId: req.id, stage: "MANAGER", approverId: mgrUser, decision: "APPROVED", decidedAt: new Date(`${mgrAt}T10:00:00+08:00`) } });
    await db.leaveApproval.create({ data: { leaveRequestId: req.id, stage: "HR", approverId: hrApprover(p, leaveSerial++), decision: "APPROVED", decidedAt: new Date(`${hrAt}T11:00:00+08:00`) } });
    if (t.hasBalance) {
      await db.leaveBalance.update({ where: { employeeId_leaveTypeId_year: { employeeId: id, leaveTypeId: t.id, year: Number(start.slice(0, 4)) } }, data: { taken: { increment: days } } });
      const b = balances.get(`${id}|${code}`);
      if (b) b.used += days;
    }
    await db.leaveTransaction.create({ data: { employeeId: id, leaveTypeId: t.id, year: Number(start.slice(0, 4)), leaveRequestId: req.id, type: "DEDUCTION", days: (-days).toFixed(1), note: "Approved leave" } });
    if (portion === "FULL") for (const d of dates) leaveDates.add(`${id}|${d}`);
    return req;
  }

  // Extended leave for the two ON_LEAVE employees
  for (const [slot, code] of Object.entries(ON_LEAVE_SLOTS)) {
    const p = wf.byKey.get(slot)!;
    const start = addDaysISO(today, code === "MAT" ? -77 : -12);
    const end = addDaysISO(start, code === "MAT" ? 97 : 29);
    await recordLeave(p, code, start, end, { reason: code === "MAT" ? "Maternity leave" : "Hospitalisation and post-surgery recovery (medical certificate on file)", afterTheFact: code === "HL" });
    usedDates.set(empId.get(p.key)!, new Set(Array.from({ length: 140 }, (_, i) => addDaysISO(start, i - 20))));
  }

  const yesterday = addDaysISO(today, -1);
  async function randomLeave(p: Person, code: string, len: number, reason: string, outcome: "APPROVED" | "REJECTED" | "CANCELLED" = "APPROVED", portion: "FULL" | "AM" | "PM" = "FULL") {
    const id = empId.get(p.key)!;
    const from = p.join > `${year}-01-02` ? p.join : `${year}-01-02`;
    if (from >= yesterday) return;
    const used = usedDates.get(id) ?? new Set<ISODate>();
    usedDates.set(id, used);
    const span = Math.round((Date.parse(yesterday) - Date.parse(from)) / 86_400_000);
    for (let attempt = 0; attempt < 12; attempt++) {
      let d = addDaysISO(from, randInt(0, span));
      const dates: ISODate[] = [];
      while (dates.length < len && d <= yesterday) {
        if (dayShift(p, d) && !holidaySet.has(d)) dates.push(d);
        d = addDaysISO(d, 1);
      }
      if (dates.length < len || dates.some((x) => used.has(x)) || dates[0].slice(0, 4) !== String(year)) continue;
      const b = balances.get(`${id}|${code}`);
      const need = portion === "FULL" ? len : 0.5;
      if (b && outcome === "APPROVED" && b.used + need > b.entitled) return;
      for (const x of dates) used.add(x);
      await recordLeave(p, code, dates[0], dates[dates.length - 1], { reason, portion, outcome, afterTheFact: ["ML", "EL", "CL"].includes(code) });
      return;
    }
  }
  const AL_REASONS = ["Family trip to Langkawi", "Balik kampung", "Personal matters", "Wedding of a sibling", "School holidays with children", "House moving", "Renewing passport and personal errands", "Festive preparations"];
  for (const p of active) {
    if (ON_LEAVE_SLOTS[p.key]) continue;
    const r = rand();
    const alCount = r < 0.12 ? 0 : r < 0.45 ? 1 : r < 0.85 ? 2 : 3;
    for (let i = 0; i < alCount; i++) {
      const half = rand() < 0.15;
      await randomLeave(p, "AL", half ? 1 : randInt(1, 3), pick(AL_REASONS), "APPROVED", half ? pick(["AM", "PM"] as const) : "FULL");
    }
    const ml = rand();
    for (let i = 0; i < (ml < 0.45 ? 0 : ml < 0.85 ? 1 : 2); i++) await randomLeave(p, "ML", randInt(1, 2), pick(["Fever", "Flu and sore throat", "Food poisoning", "Back pain", "Dental surgery", "Migraine"]));
    if (rand() < 0.2) await randomLeave(p, "EL", 1, pick(["Family emergency", "Child unwell", "Car breakdown", "Flash flood at home"]));
    if (rand() < 0.04) await randomLeave(p, "UL", randInt(2, 3), "Extended personal leave (balance exhausted)");
    if (rand() < 0.03) await randomLeave(p, "CL", 2, "Bereavement — death of an immediate family member");
    if (p.gender === "MALE" && p.marital === "MARRIED" && p.join < `${year - 1}-01-01` && rand() < 0.05) await randomLeave(p, "PAT", 5, "Birth of child");
    if (rand() < 0.05) await randomLeave(p, "AL", randInt(1, 2), pick(AL_REASONS), "REJECTED");
    if (rand() < 0.03) await randomLeave(p, "AL", 1, pick(AL_REASONS), "CANCELLED");
  }

  // ── Attendance history (generated with the same rules as live clock-ins)
  console.log("› Attendance…");
  const settings = { minOvertimeMinutes: 30, breakDeductAfterMinutes: 300 };
  const attendanceRows: Prisma.AttendanceRecordCreateManyInput[] = [];
  type OtCandidate = { employeeId: string; key: string; date: ISODate; minutes: number; dayType: "NORMAL" | "REST_DAY" | "PUBLIC_HOLIDAY" };
  const otCandidates: OtCandidate[] = [];
  const correctionCandidates: { key: string; date: ISODate; clockOut: string }[] = [];
  const demoKeys = new Set(people.filter((p) => p.persona && ["emp", "prdm", "hrm", "hre", "itm"].includes(p.persona)).map((p) => p.key));
  const factoryDept = new Set(["PROD", "WH", "QC", "MAINT"]);
  const chronicLate = new Set(active.filter(() => rand() < 0.05).map((p) => p.key));
  // Two Saturdays of rest-day overtime for the rotating lines (customer pull-in orders)
  const saturdays: ISODate[] = [];
  for (let d = windowStart; d < today; d = addDaysISO(d, 1)) if (isoWeekday(d) === 6) saturdays.push(d);
  const otSaturdays = new Set([saturdays[4], saturdays[9]].filter(Boolean));
  const phMaintenance = HOLIDAYS.map((h) => h.date).filter((d) => d >= windowStart && d < today && isoWeekday(d) <= 5).slice(-1)[0];
  const correctionWindow = addDaysISO(today, -8);
  let correctionsPicked = 0;

  for (const p of active) {
    const id = empId.get(p.key)!;
    const source = factoryDept.has(p.dept) || p.dept === "LOG" ? "IMPORT" : "WEB";
    for (let d = windowStart < p.join ? p.join : windowStart; d < today; d = addDaysISO(d, 1)) {
      const shift = dayShift(p, d);
      const holiday = holidaySet.has(d);
      // Rest-day / public-holiday overtime
      const restDayOt = !shift && otSaturdays.has(d) && p.schedule === "PROD_ROT" && p.otEligible && !leaveDates.has(`${id}|${addDaysISO(d, -1)}`) && rand() < 0.6;
      const phOt = holiday && d === phMaintenance && p.dept === "MAINT" && p.level === "STAFF" && p.schedule === "OPS";
      if (restDayOt || phOt) {
        const inAt = zonedInstant(d, phOt ? "07:55" : `07:${pad(randInt(45, 59))}`);
        const outAt = zonedInstant(d, phOt ? "17:10" : `13:${pad(randInt(0, 20))}`);
        const calc = computeAttendance({ workDate: d, shift: phOt ? shift : null, isHoliday: holiday }, inAt, outAt, settings);
        attendanceRows.push({ employeeId: id, workDate: toDbDate(d), shiftId: phOt ? (shift?.id ?? null) : null, scheduledStart: calc.scheduledStart, scheduledEnd: calc.scheduledEnd, clockInAt: inAt, clockOutAt: outAt, clockInSource: source, clockOutSource: source, breakMinutes: calc.breakMinutes, workedMinutes: calc.workedMinutes, overtimeMinutes: calc.overtimeMinutes, status: calc.status, remarks: phOt ? "Public-holiday shutdown maintenance" : "Rest-day overtime — customer pull-in order" });
        if (calc.overtimeMinutes >= 60) otCandidates.push({ employeeId: id, key: p.key, date: d, minutes: Math.floor(calc.overtimeMinutes / 15) * 15, dayType: phOt ? "PUBLIC_HOLIDAY" : "REST_DAY" });
        continue;
      }
      if (!shift || holiday) continue;
      if (leaveDates.has(`${id}|${d}`)) {
        attendanceRows.push({ employeeId: id, workDate: toDbDate(d), shiftId: shift.id, status: "ON_LEAVE" });
        continue;
      }
      const r = rand();
      if (r < (chronicLate.has(p.key) ? 0.035 : 0.012)) {
        attendanceRows.push({ employeeId: id, workDate: toDbDate(d), shiftId: shift.id, status: "ABSENT", clockInSource: "SYSTEM", remarks: "No clock-in recorded" });
        continue;
      }
      const win = scheduledWindow(d, shift);
      const lateP = chronicLate.has(p.key) ? 0.3 : factoryDept.has(p.dept) ? 0.09 : 0.06;
      const lateBy = rand() < lateP ? randInt(11, 45) : -randInt(3, 25);
      const clockIn = new Date(win.start.getTime() + lateBy * 60_000);
      const otP = !p.otEligible ? 0 : p.dept === "PROD" || p.dept === "WH" ? 0.16 : p.dept === "MAINT" ? 0.12 : 0.05;
      const early = rand() < 0.012;
      const otBy = rand() < otP ? 60 + 15 * randInt(0, 8) : randInt(0, 18);
      const clockOut = new Date(win.end.getTime() + (early ? -randInt(30, 150) : otBy) * 60_000);
      // A few recent day-shift records have a missing clock-out, later fixed through correction requests.
      const missingOut = d >= correctionWindow && !early && otBy < 30 && ["DAY", "EARLY", "OFFICE"].includes(shift.code) && correctionsPicked < 14 && (p.persona === "emp" ? correctionsPicked === 0 : !demoKeys.has(p.key) && rand() < 0.02);
      if (missingOut) {
        correctionsPicked++;
        correctionCandidates.push({ key: p.key, date: d, clockOut: shift.endTime.replace(/:00$/, `:${pad(randInt(2, 12))}`) });
      }
      const calc = computeAttendance({ workDate: d, shift, isHoliday: false }, clockIn, missingOut ? null : clockOut, settings);
      attendanceRows.push({
        employeeId: id,
        workDate: toDbDate(d),
        shiftId: shift.id,
        scheduledStart: calc.scheduledStart,
        scheduledEnd: calc.scheduledEnd,
        clockInAt: clockIn,
        clockOutAt: missingOut ? null : clockOut,
        clockInSource: source,
        clockOutSource: missingOut ? null : source,
        workMode: p.schedule === "STD" && rand() < 0.08 ? "REMOTE" : "OFFICE",
        breakMinutes: calc.breakMinutes,
        workedMinutes: calc.workedMinutes,
        lateMinutes: calc.lateMinutes,
        earlyLeaveMinutes: calc.earlyLeaveMinutes,
        overtimeMinutes: calc.overtimeMinutes,
        status: calc.status,
      });
      if (!missingOut && calc.overtimeMinutes >= 60 && p.otEligible) otCandidates.push({ employeeId: id, key: p.key, date: d, minutes: Math.floor(calc.overtimeMinutes / 15) * 15, dayType: "NORMAL" });
    }
    // Today: staff whose shift is under way have clocked in (demo accounts are left free to try it).
    const shiftToday = dayShift(p, today);
    if (shiftToday && !holidaySet.has(today) && !demoKeys.has(p.key) && !leaveDates.has(`${id}|${today}`) && p.status !== "ON_LEAVE") {
      const win = scheduledWindow(today, shiftToday);
      const now = new Date();
      if (now.getTime() > win.start.getTime() + 20 * 60_000 && now < win.end && rand() < 0.93) {
        const late = rand() < 0.08 ? randInt(11, 30) : -randInt(3, 20);
        const clockIn = new Date(Math.min(now.getTime() - 60_000, win.start.getTime() + late * 60_000));
        const calc = computeAttendance({ workDate: today, shift: shiftToday, isHoliday: false }, clockIn, null, settings);
        attendanceRows.push({ employeeId: id, workDate: toDbDate(today), shiftId: shiftToday.id, scheduledStart: calc.scheduledStart, scheduledEnd: calc.scheduledEnd, clockInAt: clockIn, clockInSource: source, lateMinutes: calc.lateMinutes, status: calc.status });
      }
    }
  }
  await chunked(attendanceRows, 1000, (c) => db.attendanceRecord.createMany({ data: c }));

  // Overtime: older claims approved (manager → HR); recent ones go through the live workflow.
  console.log("› Overtime & attendance corrections…");
  const recentCut = addDaysISO(today, -10);
  const recent: OtCandidate[] = [];
  const hrAdminUser = userId.get(hrm.key)!;
  const otRows: Prisma.OvertimeRecordCreateManyInput[] = [];
  for (const c of otCandidates) {
    if (c.date >= recentCut) {
      recent.push(c);
      continue;
    }
    const roll = rand();
    if (roll > 0.8 && c.dayType === "NORMAL") continue; // not claimed
    const rec = await db.attendanceRecord.findUniqueOrThrow({ where: { employeeId_workDate: { employeeId: c.employeeId, workDate: toDbDate(c.date) } }, select: { id: true } });
    const p = wf.byKey.get(c.key)!;
    const rejected = roll > 0.76 && c.dayType === "NORMAL";
    otRows.push({
      employeeId: c.employeeId,
      attendanceRecordId: rec.id,
      workDate: toDbDate(c.date),
      minutes: c.minutes,
      dayType: c.dayType,
      rateMultiplier: overtimeMultiplier(c.dayType).toFixed(2),
      reason: c.dayType === "REST_DAY" ? "Rest-day production — customer pull-in order" : c.dayType === "PUBLIC_HOLIDAY" ? "Shutdown maintenance on public holiday" : pick(["Backlog recovery after machine breakdown", "Month-end shipment", "Covering absent operator", "New mould trial run", "Urgent customer order"]),
      status: rejected ? "REJECTED" : "APPROVED",
      managerApprovedById: managerUserOf(p),
      managerApprovedAt: new Date(`${addDaysISO(c.date, 1)}T10:00:00+08:00`),
      approvedById: rejected ? null : hrAdminUser,
      approvedAt: rejected ? null : new Date(`${addDaysISO(c.date, 2)}T15:00:00+08:00`),
      reviewNote: rejected ? "Overtime not pre-approved by supervisor" : null,
    });
  }
  await chunked(otRows, 1000, (c) => db.overtimeRecord.createMany({ data: c }));
  let otClaims = 0;
  for (const c of recent) {
    if (otClaims >= 30 || rand() < 0.35) continue;
    const p = wf.byKey.get(c.key)!;
    const ot = await requestOvertime(await ctx(p.key), { workDate: c.date, minutes: c.minutes, reason: pick(["Year-end order backlog", "Covering evening shift absentee", "Machine breakdown recovery", "Urgent shipment for OEM customer"]) }).catch(() => null);
    if (!ot) continue;
    otClaims++;
    const mgr = p.managerKey ? await ctx(p.managerKey) : null;
    const step = otClaims % 6;
    if (!mgr || step === 0 || step === 1) continue; // pending manager
    if (step === 5) {
      await decideOvertime(mgr, ot.id, false, "Please align overtime with the shift plan first");
      continue;
    }
    await decideOvertime(mgr, ot.id, true, null); // → pending HR
    if (step === 4) await decideOvertime(hrAdmin, ot.id, true, null);
  }

  // Attendance correction requests (missed clock-outs) through the real workflow
  let corr = 0;
  for (const c of correctionCandidates) {
    const p = wf.byKey.get(c.key)!;
    const adj = await requestCorrection(await ctx(p.key), { workDate: c.date, clockIn: null, clockOut: c.clockOut, clockOutNextDay: false, reason: pick(["Forgot to clock out — biometric queue at shift change", "Time clock offline at shift end", "Left via side gate during fire drill"]) }, new Date());
    corr++;
    const mgr = p.managerKey ? await ctx(p.managerKey) : null;
    if (!mgr) continue;
    if (corr % 7 === 3) await reviewCorrection(mgr, adj.id, false, "Gate log shows exit at an earlier time — please resubmit");
    else if (corr % 2 === 1 || p.persona === "emp") await reviewCorrection(mgr, adj.id, true, "Confirmed with line leader");
  }
  // HR adjustment for an absence caused by a terminal fault
  const absentOffice = await db.attendanceRecord.findFirst({ where: { status: "ABSENT", workDate: { gte: toDbDate(addDaysISO(today, -20)) }, employee: { workSchedule: { code: "STD" } }, employeeId: { notIn: [hrExec.employeeId!] } }, orderBy: { workDate: "desc" } });
  if (absentOffice) {
    const { fromDbDate } = await import("../src/lib/time");
    await hrAdjustAttendance(hrExec, { employeeId: absentOffice.employeeId, workDate: fromDbDate(absentOffice.workDate), clockIn: "08:57", clockOut: "18:04", clockOutNextDay: false, reason: "Biometric terminal outage at main entrance — presence confirmed by CCTV and manager" });
  }

  // ── Payroll: processed months through the real maker-checker workflow
  console.log("› Payroll (this takes a minute)…");
  const comp = async (code: string) => (await db.salaryComponent.findUniqueOrThrow({ where: { code } })).id;
  const loan = await comp("LOAN"), incentive = await comp("INCENTIVE"), commission = await comp("COMMISSION"), bonus = await comp("BONUS"), medClaim = await comp("MED_CLAIM"), advance = await comp("ADVANCE");
  const salesExecs = active.filter((p) => p.pos === "SLS-EXE" && p.join < m0.start);
  const loanees = active.filter((p) => p.level === "STAFF" && p.join < `${year - 1}-01-01`).slice(0, 4);
  const employedIn = (p: Person, end: ISODate) => p.join <= end && (!p.exit || p.exit.date >= end.slice(0, 8) + "01");
  async function monthlyVariables(periodId: string, end: ISODate, month: number) {
    for (const p of [...salesExecs, ...people.filter((x) => x.isHistorical && x.pos === "SLS-EXE")].filter((x) => employedIn(x, end))) await saveVariableItem(hrExec, { periodId, employeeId: empId.get(p.key)!, componentId: commission, amount: 300 + Math.round(rand() * 1200), note: "Monthly sales commission" });
    for (const p of loanees) await saveVariableItem(hrExec, { periodId, employeeId: empId.get(p.key)!, componentId: loan, amount: 150, note: "Staff loan instalment" });
    for (const p of active.filter((x) => employedIn(x, end) && rand() < 0.03)) await saveVariableItem(hrExec, { periodId, employeeId: empId.get(p.key)!, componentId: medClaim, amount: randInt(4, 25) * 10, note: "Panel clinic outside network" });
    // Line output incentive for the best-performing line of the month
    const line = (month % 4) + 1;
    for (const p of active.filter((x) => x.dept === "PROD" && x.team?.startsWith(`Line ${line}`) && x.level !== "SUP" && employedIn(x, end))) await saveVariableItem(hrExec, { periodId, employeeId: empId.get(p.key)!, componentId: incentive, amount: p.level === "LEAD" ? 150 : 80, note: `Line ${line} output incentive` });
  }
  for (let month = 1; payrollMonths[0].year === year && month < payrollMonths[0].month; month++) {
    const end = monthBounds(year, month).end;
    const period = await openPeriod(hrExec, year, month);
    await monthlyVariables(period.id, end, month);
    if (month === 3) {
      for (const p of people.filter((x) => x.join < `${year - 1}-07-01` && employedIn(x, end))) {
        const factor = pick([0.5, 1, 1, 1, 1.5, 2]);
        await saveVariableItem(hrExec, { periodId: period.id, employeeId: empId.get(p.key)!, componentId: bonus, amount: Math.round(p.basic * factor), note: `${year - 1} performance bonus (${factor} month)` });
      }
    }
    const run = await createRun(hrExec, period.id);
    await submitRun(hrExec, run.id);
    await approveRun(hrAdmin, run.id);
    await markRunPaid(hrAdmin, run.id);
    await lockPayrollRun(hrAdmin, run.id);
    process.stdout.write(`  ${year}-${pad(month)} ✓\n`);
  }
  for (const [idx, pm] of payrollMonths.entries()) {
    const end = monthBounds(pm.year, pm.month).end;
    const period = await openPeriod(hrExec, pm.year, pm.month);
    await monthlyVariables(period.id, end, pm.month);
    if (idx === 1) await saveVariableItem(hrExec, { periodId: period.id, employeeId: empId.get(loanees[0]?.key ?? persona("emp").key)!, componentId: advance, amount: 300, note: "Salary advance recovery" });
    const run = await createRun(hrExec, period.id);
    await submitRun(hrExec, run.id);
    await approveRun(hrAdmin, run.id);
    if (idx < 2) await markRunPaid(hrAdmin, run.id);
    if (idx === 0) await lockPayrollRun(hrAdmin, run.id);
    process.stdout.write(`  ${pm.year}-${pad(pm.month)} ✓\n`);
  }
  // Current month: open period with year-end bonus entered, not yet calculated.
  const cur = await openPeriod(hrExec, year, curMonth);
  if (curMonth === 12) {
    for (const p of active.filter((x) => x.join < `${year}-01-01` && (x.level === "STAFF" || x.level === "LEAD") && rand() < 0.25)) await saveVariableItem(hrExec, { periodId: cur.id, employeeId: empId.get(p.key)!, componentId: bonus, amount: p.basic, note: "Year-end bonus (1 month)" });
  }

  // ── Live leave workflow (pending, manager-approved, approved, rejected, cancelled)
  console.log("› Leave workflow…");
  const wd = (base: ISODate, offset: number) => {
    let d = addDaysISO(base, offset);
    while (isoWeekday(d) > 5 || holidaySet.has(d)) d = addDaysISO(d, 1);
    return d;
  };
  const apply = async (k: string, typeCode: string, s: ISODate, e: ISODate, reason: string, portion: "FULL" | "AM" | "PM" = "FULL") => applyLeave(await ctx(k), { leaveTypeId: leaveTypes.get(typeCode)!.id, startDate: s, endDate: e, dayPortion: portion, reason });
  const mgrCtx = async (k: string) => ctx(wf.byKey.get(k)!.managerKey!);
  // Demo employee: pending with the line leader (also visible to the Production Manager)
  await apply(persona("emp").key, "AL", wd(today, 10), wd(today, 11), "Year-end family holiday");
  // Line peer: manager-approved, pending HR
  const lr2 = await apply(persona("peer").key, "AL", wd(today, 6), wd(today, 6), "Moving house");
  await decideLeave(await mgrCtx(persona("peer").key), lr2.id, true, "Approved — relief operator arranged");
  // Fully approved
  const l2op = active.find((p) => p.team === "Line 2 · Team 2B" && p.pos === "PRD-MOP")!;
  const lr3 = await apply(l2op.key, "AL", wd(today, 14), wd(today, 14), "Child's school event", "PM");
  await decideLeave(await mgrCtx(l2op.key), lr3.id, true, null);
  await decideLeave(hrExec, lr3.id, true, null);
  // Rejected by line leader
  const l3op = active.find((p) => p.team === "Line 3 · Team 3A" && p.pos === "PRD-MOP" && p.citizenship === "CITIZEN")!;
  const lr4 = await apply(l3op.key, "AL", wd(today, 4), wd(today, 5), "Personal errands");
  await decideLeave(await mgrCtx(l3op.key), lr4.id, false, "Line 3 mould changeover that week — please choose another date");
  // Rejected by HR after manager approval
  const fork = active.find((p) => p.pos === "WH-FORK" && p.persona !== "fork" && p.status === "ACTIVE")!;
  const lr5 = await apply(fork.key, "AL", wd(today, 8), wd(today, 9), "Family trip");
  await decideLeave(await mgrCtx(fork.key), lr5.id, true, null);
  await decideLeave(hrAdmin, lr5.id, false, "Year-end stock-take — warehouse leave freeze");
  // Cancelled by the employee
  const eng = active.find((p) => p.pos === "ENG-IE" && p.status === "ACTIVE")!;
  const lr6 = await apply(eng.key, "AL", wd(today, 20), wd(today, 22), "Overseas holiday");
  await cancelLeave(await ctx(eng.key), lr6.id, "Trip postponed");
  // Pending in the demo manager's own queue (direct report) and the manager's own request
  await apply("PRD-SUP#1", "AL", wd(today, 15), wd(today, 15), "Medical check-up for parent");
  await apply(persona("prdm").key, "AL", wd(today, 25), wd(today, 26), "Year-end break");
  await apply(hre.key, "AL", wd(today, 12), wd(today, 12), "Convocation ceremony");
  await apply(persona("acc").key, "EL", wd(today, 3), wd(today, 3), "Car service appointment");
  await apply("MNT-MECH#1", "CL", wd(today, 1), wd(today, 2), "Bereavement — grandparent");
  const pat = active.find((p) => p.gender === "MALE" && p.marital === "MARRIED" && p.dept === "LOG" && p.join < `${year - 1}-01-01`);
  if (pat) await apply(pat.key, "PAT", wd(today, 7), addDaysISO(wd(today, 7), 4), "Expected birth of second child").catch(() => undefined);

  // ── Recruitment
  console.log("› Recruitment…");
  const headOf = (dept: string) => active.find((p) => p.dept === dept && p.level === "HEAD")!;
  const future = (n: number) => addDaysISO(today, n);
  const vac = async (title: string, dept: string, pos: string, type: "PERMANENT" | "CONTRACT" | "TEMPORARY", min: number, max: number, openings: number, description: string, requirements: string, status: "OPEN" | "DRAFT" = "OPEN", closing: number | null = 30) =>
    saveVacancy(hrExec, { title, departmentId: deptId.get(dept)!, positionId: posId.get(pos)!, hiringManagerId: empId.get(headOf(dept).key)!, employmentType: type, location: "Shah Alam Plant", description, requirements, salaryMin: min, salaryMax: max, openings, closingDate: closing === null ? null : future(closing), status });
  const vMop = await vac("Machine Operator (Rotating Shift)", "PROD", "PRD-MOP", "PERMANENT", 1800, 2300, 4, "Operate CNC and injection moulding machines on a 3-shift rotation, perform first-piece checks and record output in the shift log.", "SPM; able to work rotating shifts; experience in a manufacturing environment is an advantage.");
  const vQi = await vac("Quality Inspector", "QC", "QC-QI", "PERMANENT", 2000, 2600, 2, "Carry out in-process and final inspection using vernier, micrometer and gauges; record results and raise non-conformance reports.", "SPM/Certificate; basic measurement skills; attention to detail; shift work.");
  const vElec = await vac("Electrical Technician", "MAINT", "MNT-ELEC", "PERMANENT", 2800, 3800, 1, "Troubleshoot and maintain machine electrical systems, PLC panels and plant utilities; support preventive maintenance.", "Certificate/Diploma in Electrical Engineering; Suruhanjaya Tenaga competency (PW2/PW4) preferred.");
  const vPe = await vac("Process Engineer", "ENG", "ENG-PE", "PERMANENT", 4500, 6500, 1, "Own process parameters for moulding and machining lines, drive yield improvement and lead PFMEA and control-plan updates.", "Degree in Mechanical/Manufacturing Engineering; 3+ years process engineering; Six Sigma Green Belt an advantage.");
  const vSales = await vac("Sales Executive (OEM Accounts)", "SALES", "SLS-EXE", "PERMANENT", 3300, 4200, 1, "Manage OEM customer accounts, prepare quotations and coordinate delivery schedules with production planning.", "Diploma/Degree; 2+ years B2B sales in manufacturing; driving licence.");
  const vFork = await vac("Forklift Operator (Temporary)", "WH", "WH-FORK", "TEMPORARY", 2000, 2400, 2, "Load and unload materials, move pallets between stores and production, and support year-end stock-take.", "Valid forklift competency certificate; able to work rotating shifts.");
  await vac("Safety Officer", "HSE", "HSE-SO", "PERMANENT", 3800, 5000, 1, "Implement the OSH management system, conduct HIRARC and inspections, and coordinate the safety committee.", "Registered Safety and Health Officer (DOSH); 3+ years in manufacturing.", "DRAFT", null);

  const hrExecUser = userId.get(hre.key)!;
  const candPool = { first: ["Hakim", "Grace", "Vikram", "Nadia", "Ethan", "Aisyah", "Marcus", "Lavanya", "Irfan", "Chloe", "Faiz", "Wen Hui", "Kumar", "Syafiq", "Amira", "Jason", "Hafizah", "Raj", "Elaine", "Zul", "Nabila", "Daniel", "Sharifah", "Ken", "Puspa", "Azim", "Yasmin", "Kelvin"], last: ["Zainal", "Teo", "Pillai", "Rosli", "Yap", "Mokhtar", "Ong", "Krishnan", "Hakimi", "Leong", "Rahman", "Chew", "Velu", "Nordin", "Salleh", "Tan", "Idris", "Menon", "Soh", "Arif", "Hamdan", "Kok", "Alwi", "Wee", "Devi", "Shah", "Halim", "Loo"] };
  const order = ["APPLIED", "SCREENING", "SHORTLISTED", "INTERVIEW", "OFFERED"] as const;
  type Stage = (typeof order)[number] | "REJECTED" | "WITHDRAWN";
  const pipeline: { vac: typeof vMop; title: string; stages: Stage[] }[] = [
    { vac: vMop, title: "Machine Operator", stages: ["OFFERED", "INTERVIEW", "INTERVIEW", "SHORTLISTED", "SCREENING", "APPLIED", "APPLIED", "REJECTED", "WITHDRAWN"] },
    { vac: vQi, title: "Quality Inspector", stages: ["INTERVIEW", "SHORTLISTED", "SCREENING", "APPLIED", "REJECTED"] },
    { vac: vElec, title: "Electrical Technician", stages: ["INTERVIEW", "SHORTLISTED", "APPLIED"] },
    { vac: vPe, title: "Process Engineer", stages: ["OFFERED", "INTERVIEW", "REJECTED", "APPLIED"] },
    { vac: vSales, title: "Sales Executive", stages: ["SHORTLISTED", "SCREENING", "APPLIED"] },
    { vac: vFork, title: "Forklift Operator", stages: ["SCREENING", "APPLIED"] },
  ];
  let ci = 0;
  const panelFor = (vacancy: typeof vMop) => [userId.get(people.find((p) => empId.get(p.key) === vacancy.hiringManagerId)!.key)!, hrExecUser];
  for (const pl of pipeline) {
    for (const stage of pl.stages) {
      const first = candPool.first[ci % candPool.first.length];
      const last = candPool.last[(ci * 7 + 3) % candPool.last.length];
      ci++;
      const cand = await saveCandidate(hrExec, { firstName: first, lastName: last, email: `${first.toLowerCase().replace(/\s/g, "")}.${last.toLowerCase()}${ci}@candidate.example`, phone: `+60 1${ci % 9}-002 ${pad(ci * 37, 4)}`, currentCompany: pick(["Contoh Precision Sdn Bhd", "Sample Plastics Industries", "Demo Electronics (M)", "Acme Components", "Fictive Logistics"]), currentTitle: pl.title, yearsExperience: randInt(1, 9), expectedSalary: Number(pl.vac.salaryMin ?? 2000) + randInt(0, 8) * 100, source: pick(["JobStreet", "Hiredly", "Referral", "Walk-in", "LinkedIn", "Company website", "MYFutureJobs"]), notes: null, vacancyId: null }, null);
      const app = await applyToVacancy(hrExec, cand.id, pl.vac.id);
      if (stage === "REJECTED") {
        await moveStage(hrExec, { applicationId: app.id, stage: "SCREENING", note: null });
        await moveStage(hrExec, { applicationId: app.id, stage: "REJECTED", note: pick(["Not available for shift work", "Expected salary above range", "Did not meet minimum qualification"]) });
        continue;
      }
      if (stage === "WITHDRAWN") {
        await moveStage(hrExec, { applicationId: app.id, stage: "WITHDRAWN", note: "Accepted another offer" });
        continue;
      }
      for (const s of order.slice(1, order.indexOf(stage) + 1)) {
        if (s === "INTERVIEW") {
          const iv = await scheduleInterview(hrExec, { applicationId: app.id, scheduledAt: `${addDaysISO(today, stage === "INTERVIEW" ? randInt(1, 6) : -randInt(8, 15))}T${pick(["10:00", "11:00", "14:30", "15:30"])}:00+08:00`, durationMinutes: 45, mode: pick(["ONSITE", "ONSITE", "VIDEO"] as const), location: "Meeting Room 2, Admin Block", round: 1, interviewerIds: panelFor(pl.vac), notes: null });
          if (stage === "OFFERED") {
            const hm = people.find((p) => empId.get(p.key) === pl.vac.hiringManagerId)!;
            await submitFeedback(await ctx(hm.key), { interviewId: iv.id, rating: 5, recommendation: "STRONG_HIRE", strengths: "Relevant shop-floor experience and good safety awareness", concerns: null, comments: null });
            await submitFeedback(hrExec, { interviewId: iv.id, rating: 4, recommendation: "HIRE", strengths: "Good attitude and stable work history", concerns: "One-month notice period", comments: null });
          }
        } else if (s === "OFFERED") {
          const offer = await createOffer(hrExec, { applicationId: app.id, positionTitle: pl.title, offeredSalary: Number(pl.vac.salaryMax ?? 3000) - 100, startDate: addDaysISO(today, 30), expiryDate: addDaysISO(today, 10), notes: "Shift allowance and attendance allowance as per company policy" });
          await setOfferStatus(hrExec, offer.id, "SENT");
        } else {
          await moveStage(hrExec, { applicationId: app.id, stage: s, note: null, rating: s === "SHORTLISTED" ? randInt(3, 5) : null });
        }
      }
    }
  }
  await db.jobVacancy.update({ where: { id: vFork.id }, data: { status: "ON_HOLD" } });

  // Filled vacancies: recent joiners hired through recruitment (historical records).
  const hires: { title: string; dept: string; pos: string; keys: string[] }[] = [
    { title: "QA Executive", dept: "QC", pos: "QC-QAE", keys: [persona("qa").key] },
    { title: "Production Operators — Q3 intake", dept: "PROD", pos: "PRD-MOP", keys: ["PRD-MOP#7", "PRD-MOP#15"] },
    { title: "Purchasing Executive", dept: "PROC", pos: "PRC-PUR", keys: ["PRC-PUR#3"] },
  ];
  for (const h of hires) {
    const hiredPeople = h.keys.map((k) => wf.byKey.get(k)!);
    const firstJoin = hiredPeople.map((p) => p.join).sort()[0];
    const v = await db.jobVacancy.create({ data: { code: `JV-${firstJoin.slice(0, 4)}-H${pad(hires.indexOf(h) + 1, 2)}`, title: h.title, departmentId: deptId.get(h.dept)!, positionId: posId.get(h.pos), hiringManagerId: empId.get(headOf(h.dept).key), employmentType: "PERMANENT", location: "Shah Alam Plant", description: `Recruitment for ${h.title} (completed).`, requirements: "See job description.", openings: h.keys.length, status: "FILLED", postedAt: new Date(`${addDaysISO(firstJoin, -60)}T09:00:00+08:00`), closingDate: toDbDate(addDaysISO(firstJoin, -30)), createdById: userId.get(hre.key) } });
    for (const p of hiredPeople) {
      const appliedAt = new Date(`${addDaysISO(p.join, -50)}T10:00:00+08:00`);
      const cand = await db.candidate.create({ data: { firstName: p.first, lastName: p.last, email: `${p.email.split("@")[0]}@candidate.example`, phone: p.phone, currentTitle: posTitle(p.pos), yearsExperience: randInt(1, 6), expectedSalary: p.basic.toFixed(2), source: pick(["JobStreet", "Referral", "Walk-in"]), createdAt: appliedAt } });
      const app = await db.application.create({ data: { vacancyId: v.id, candidateId: cand.id, stage: "HIRED", rating: 4, hiredEmployeeId: empId.get(p.key), appliedAt } });
      const steps = ["APPLIED", "SCREENING", "SHORTLISTED", "INTERVIEW", "OFFERED", "HIRED"] as const;
      for (const [i, s] of steps.entries()) await db.applicationEvent.create({ data: { applicationId: app.id, fromStage: i ? steps[i - 1] : null, toStage: s, actorId: userId.get(hre.key), note: s === "HIRED" ? `Converted to employee` : null, createdAt: new Date(appliedAt.getTime() + i * 6 * 86_400_000) } });
      const iv = await db.interview.create({ data: { applicationId: app.id, round: 1, scheduledAt: new Date(appliedAt.getTime() + 18 * 86_400_000), durationMinutes: 45, mode: "ONSITE", location: "Meeting Room 2, Admin Block", status: "COMPLETED", createdById: userId.get(hre.key) } });
      const hmUser = userId.get(headOf(h.dept).key)!;
      await db.interviewInterviewer.createMany({ data: [{ interviewId: iv.id, userId: hmUser }, { interviewId: iv.id, userId: hrExecUser }] });
      await db.interviewFeedback.createMany({ data: [{ interviewId: iv.id, interviewerId: hmUser, rating: 4, recommendation: "HIRE", strengths: "Solid technical fundamentals" }, { interviewId: iv.id, interviewerId: hrExecUser, rating: 4, recommendation: "HIRE", strengths: "Good communication" }] });
      await db.jobOffer.create({ data: { applicationId: app.id, positionTitle: posTitle(p.pos), offeredSalary: p.basic.toFixed(2), startDate: toDbDate(p.join), expiryDate: toDbDate(addDaysISO(p.join, -14)), status: "ACCEPTED", respondedAt: new Date(`${addDaysISO(p.join, -20)}T16:00:00+08:00`), createdById: userId.get(hre.key) } });
    }
  }

  // ── Performance: history (2025, H1) and the current annual cycle
  console.log("› Performance…");
  const goalLibrary: Record<string, [string, string, number][]> = {
    "PRD-STAFF": [["Achieve ≥ 95% of standard hourly output", "Output vs standard", 40], ["Scrap rate ≤ 1.5%", "Scrap %", 30]],
    "PRD-LEAD": [["Line OEE ≥ 85%", "OEE %", 40], ["Zero lost-time incidents on the line", "LTI count", 20], ["Schedule adherence ≥ 98%", "Schedule adherence", 20]],
    QC: [["Customer PPM ≤ 150", "Defect PPM", 40], ["Release lots within 2 h of request", "Inspection lead time", 30]],
    WH: [["Inventory accuracy ≥ 99.5%", "Cycle-count accuracy", 40], ["On-time picking ≥ 98%", "OTIF %", 30]],
    MAINT: [["Preventive maintenance compliance ≥ 95%", "PM compliance", 40], ["Unplanned downtime ≤ 2%", "Downtime %", 30]],
    ENG: [["Close two kaizen projects", "Projects closed", 40], ["Line balance efficiency ≥ 90%", "LBE %", 30]],
    HR: [["Time-to-fill ≤ 30 days", "Days to fill", 40], ["Payroll accuracy 100%", "Payroll errors", 30]],
    FIN: [["Close books by working day 5", "Close day", 50], ["Reduce receivables > 60 days by 20%", "Aged AR", 30]],
    PROC: [["3% cost savings on direct materials", "Savings %", 40], ["Supplier on-time delivery ≥ 95%", "Supplier OTD", 30]],
    LOG: [["On-time delivery ≥ 97%", "OTD %", 40], ["Reduce fuel cost per trip by 5%", "RM per trip", 20]],
    SALES: [["Achieve annual sales target", "Revenue vs target", 50], ["Win three new OEM accounts", "New accounts", 30]],
    ADMIN: [["Resolve facility requests within 2 days", "SLA %", 40]],
    HSE: [["Zero DOSH-reportable incidents", "Incidents", 40], ["100% safety induction coverage", "Coverage %", 30]],
    RND: [["Release two new product prototypes", "Prototypes", 40], ["Reduce BOM cost by 5%", "BOM cost", 30]],
    IT: [["System uptime ≥ 99.5%", "Uptime %", 40], ["Resolve P1 tickets within 4 hours", "SLA %", 30]],
    MGMT: [["Achieve FY revenue and EBITDA plan", "Plan attainment", 50], ["Keep employee turnover below 12%", "Turnover %", 30]],
  };
  const goalsFor = (p: Person) => goalLibrary[p.dept === "PROD" ? (p.level === "STAFF" ? "PRD-STAFF" : "PRD-LEAD") : p.dept] ?? [["Deliver role objectives", "Objectives met", 60]];

  // 2025 annual review — completed history, written directly (acknowledged in January).
  const fy25 = await saveCycle(hrAdmin, { name: `${year - 1} Annual Review`, periodType: "ANNUAL", startDate: `${year - 1}-01-01`, endDate: `${year - 1}-12-31`, selfAssessmentDue: `${year}-01-10`, managerReviewDue: `${year}-01-24` });
  await activateCycle(hrAdmin, fy25.id);
  for (const r of await db.performanceReview.findMany({ where: { cycleId: fy25.id } })) {
    const p = byEmpId.get(r.employeeId)!;
    const goals = goalsFor(p);
    const scores: { criterion: string; goalId: string | null; weight: number; self: number; mgr: number }[] = [];
    for (const [title, kpi, weight] of goals) {
      const g = await db.performanceGoal.create({ data: { employeeId: r.employeeId, cycleId: fy25.id, title, kpi, weight, progress: 100, status: "COMPLETED", dueDate: toDbDate(`${year - 1}-12-31`) } });
      scores.push({ criterion: title, goalId: g.id, weight, self: randInt(3, 5), mgr: randInt(2, 5) });
    }
    const rem = Math.max(0, 100 - goals.reduce((a, g) => a + g[2], 0));
    for (const c of COMPETENCIES) scores.push({ criterion: c, goalId: null, weight: Math.floor(rem / COMPETENCIES.length), self: randInt(3, 5), mgr: randInt(3, 5) });
    await db.performanceScore.createMany({ data: scores.map((s) => ({ reviewId: r.id, criterion: s.criterion, goalId: s.goalId, weight: s.weight, selfScore: s.self, managerScore: p.managerKey ? s.mgr : null })) });
    if (!p.managerKey) continue;
    const score = weightedScore(scores.map((s) => ({ weight: s.weight, score: s.mgr })));
    await db.performanceReview.update({ where: { id: r.id }, data: { status: "ACKNOWLEDGED", selfComments: "Met most of my objectives for the year.", selfSubmittedAt: new Date(`${year}-01-08T10:00:00+08:00`), managerComments: score >= 3.5 ? "Strong year — a dependable contributor." : "Steady performance; focus on consistency next year.", managerSubmittedAt: new Date(`${year}-01-20T15:00:00+08:00`), overallScore: score.toFixed(2), overallRating: ratingLabel(score), acknowledgedAt: new Date(`${year}-01-27T09:00:00+08:00`) } });
  }
  await closeCycle(hrAdmin, fy25.id);

  // H1 mid-year review through the real workflow
  const h1 = await saveCycle(hrAdmin, { name: `${year} Mid-Year Review`, periodType: "SEMI_ANNUAL", startDate: `${year}-01-01`, endDate: `${year}-06-30`, selfAssessmentDue: `${year}-07-10`, managerReviewDue: `${year}-07-24` });
  await activateCycle(hrAdmin, h1.id);
  for (const r of await db.performanceReview.findMany({ where: { cycleId: h1.id } })) {
    const p = byEmpId.get(r.employeeId)!;
    const ec = await ctx(p.key);
    for (const [title, kpi, weight] of goalsFor(p)) await saveGoal(ec, { employeeId: r.employeeId, cycleId: h1.id, title, kpi, target: null, description: null, weight, dueDate: `${year}-06-30` });
    const crit = await reviewCriteria(r.id);
    await submitSelfAssessment(ec, { reviewId: r.id, comments: "I met my main objectives for the half-year and supported the team during peak periods.", scores: crit.map((c) => ({ ...c, score: randInt(3, 5), comment: null })) });
    if (!p.managerKey) continue;
    await submitManagerReview(await ctx(p.managerKey), { reviewId: r.id, comments: pick(["Solid first half. Keep developing cross-shift collaboration.", "Good discipline and output; work on reducing rework.", "Reliable performer — ready for more responsibility.", "Meets expectations; improve punctuality."]), scores: crit.map((c) => ({ ...c, score: randInt(2, 5), comment: null })) });
    if (rand() < 0.8) await acknowledgeReview(ec, r.id);
  }
  await closeCycle(hrAdmin, h1.id);

  // Current annual cycle: goals set, a mix of self-assessments and manager evaluations in progress.
  const fy = await saveCycle(hrAdmin, { name: `${year} Annual Review`, periodType: "ANNUAL", startDate: `${year}-01-01`, endDate: `${year}-12-31`, selfAssessmentDue: `${year}-12-15`, managerReviewDue: `${year}-12-31` });
  await activateCycle(hrAdmin, fy.id);
  for (const [i, r] of (await db.performanceReview.findMany({ where: { cycleId: fy.id }, orderBy: { employeeId: "asc" } })).entries()) {
    const p = byEmpId.get(r.employeeId)!;
    const ec = await ctx(p.key);
    for (const [title, kpi, weight] of goalsFor(p)) {
      const g = await saveGoal(ec, { employeeId: r.employeeId, cycleId: fy.id, title, kpi, target: null, description: null, weight, dueDate: `${year}-12-31` });
      const progress = randInt(4, 10) * 10;
      await db.performanceGoal.update({ where: { id: g.id }, data: { progress, status: progress === 100 ? "COMPLETED" : "IN_PROGRESS" } });
    }
    if (p.persona === "emp" || p.status === "PROBATION") continue; // demo employee keeps the self-assessment to try
    if (i % 5 < 2) {
      const crit = await reviewCriteria(r.id);
      await submitSelfAssessment(ec, { reviewId: r.id, comments: "A productive year with key deliverables completed; I aim to take on more ownership next year.", scores: crit.map((c) => ({ ...c, score: randInt(3, 5), comment: null })) });
      if (i % 5 === 0 && p.managerKey && rand() < 0.5) await submitManagerReview(await ctx(p.managerKey), { reviewId: r.id, comments: "Good year overall. Discussed development plan for next year.", scores: crit.map((c) => ({ ...c, score: randInt(3, 5), comment: null })) });
    }
  }
  await db.notification.updateMany({ where: { title: { in: [`${year - 1} Annual Review has started`, `${year} Mid-Year Review has started`] } }, data: { readAt: new Date() } });

  // ── Training
  console.log("› Training…");
  const cat = new Map((await db.trainingCategory.findMany()).map((c) => [c.name, c.id]));
  const ids = (ps: Person[]) => ps.map((p) => empId.get(p.key)!);
  const joinedBefore = (d: ISODate) => active.filter((p) => p.join < d);
  async function completedProgramme(input: { title: string; category: string; description: string; provider: string; trainer: string | null; mode: "CLASSROOM" | "ONLINE" | "HYBRID"; location: string; daysAgo: number; days: number; hours: number; cost: number; skills: string; mandatory: boolean; hrdf: boolean }, participants: Person[], cert?: { title: string; issuer: string; validYears: number; prefix: string; share: number }) {
    const start = addDaysISO(today, -input.daysAgo);
    const end = addDaysISO(start, input.days - 1);
    const prog = await saveProgramme(hrExec, { title: input.title, categoryId: cat.get(input.category)!, description: input.description, provider: input.provider, trainer: input.trainer, mode: input.mode, location: input.location, startDate: start, endDate: end, durationHours: input.hours, capacity: Math.max(participants.length, 10), cost: input.cost, skills: input.skills, isMandatory: input.mandatory, hrdfClaimable: input.hrdf, status: "OPEN" });
    const sessions = [];
    for (let k = 0; k < input.days; k++) sessions.push(await addSession(hrExec, { programmeId: prog.id, title: input.days > 1 ? `Day ${k + 1}` : "Session", startsAt: `${addDaysISO(start, k)}T09:00:00+08:00`, endsAt: `${addDaysISO(start, k)}T${input.hours / input.days >= 7 ? "17:00" : "13:00"}:00+08:00`, location: input.location }));
    await assignParticipants(hrExec, { programmeId: prog.id, employeeIds: ids(participants) });
    let certs = 0;
    for (const en of await db.trainingEnrollment.findMany({ where: { programmeId: prog.id } })) {
      const outcome = rand();
      const status = outcome < 0.9 ? "COMPLETED" : outcome < 0.95 ? "NO_SHOW" : "FAILED";
      for (const s of sessions) await markSessionAttendance(hrExec, s.id, en.id, status !== "NO_SHOW");
      await completeEnrollment(hrExec, { enrollmentId: en.id, status, score: status === "NO_SHOW" ? null : status === "FAILED" ? randInt(40, 59) : randInt(65, 98), feedback: null });
      if (cert && status === "COMPLETED" && rand() < cert.share) {
        certs++;
        await addCertificate(hrExec, { employeeId: en.employeeId, enrollmentId: en.id, title: cert.title, issuer: cert.issuer, issuedDate: end, expiryDate: cert.validYears ? addDaysISO(end, 365 * cert.validYears) : null, credentialId: `${cert.prefix}-${end.slice(0, 4)}-${pad(certs, 4)}` }, null);
      }
    }
    await db.trainingProgramme.update({ where: { id: prog.id }, data: { status: "COMPLETED" } });
    return prog;
  }
  await completedProgramme({ title: "Factory Safety Induction & PPE", category: "Health & Safety", description: "Mandatory plant safety induction: PPE, machine guarding, emergency response, chemical labelling and incident reporting.", provider: "Internal — HSE", trainer: headOf("HSE") ? fullName(headOf("HSE")) : null, mode: "CLASSROOM", location: "Training Room, Plant 1", daysAgo: 75, days: 1, hours: 4, cost: 0, skills: "Workplace Safety, PPE", mandatory: true, hrdf: false }, joinedBefore(addDaysISO(today, -75)).filter((p) => ["PROD", "WH", "QC", "MAINT"].includes(p.dept)));
  await completedProgramme({ title: "Forklift Operator Competency Refresher", category: "Health & Safety", description: "Practical and theory refresher for powered industrial truck operators in line with DOSH guidelines.", provider: "Demo Safety Training Sdn Bhd", trainer: null, mode: "CLASSROOM", location: "Warehouse Bay 3", daysAgo: 35, days: 1, hours: 7, cost: 2800, skills: "Forklift Operation, Material Handling", mandatory: true, hrdf: true }, joinedBefore(addDaysISO(today, -35)).filter((p) => p.pos === "WH-FORK" || p.pos === "WH-STK"), { title: "Forklift Operator Competency Certificate", issuer: "Demo Safety Training Sdn Bhd", validYears: 3, prefix: "DEMO-FLT", share: 1 });
  await completedProgramme({ title: "ISO 9001:2015 Internal Auditor", category: "Quality & Productivity", description: "Audit principles, planning and reporting for internal quality audits against ISO 9001:2015.", provider: "Contoh Quality Academy", trainer: null, mode: "CLASSROOM", location: "Training Room, Admin Block", daysAgo: 50, days: 2, hours: 14, cost: 9600, skills: "ISO 9001, Internal Audit", mandatory: false, hrdf: true }, active.filter((p) => (p.dept === "QC" && p.level !== "STAFF") || p.pos === "QC-QAE" || p.pos === "ENG-PE").filter((p) => p.join < addDaysISO(today, -50)), { title: "ISO 9001:2015 Internal Auditor Certificate", issuer: "Contoh Quality Academy", validYears: 0, prefix: "DEMO-ISO", share: 1 });
  await completedProgramme({ title: "Workplace First Aid & CPR", category: "Health & Safety", description: "Basic first aid, CPR and AED use for floor first-aiders and supervisors.", provider: "Demo Medical Training Centre", trainer: null, mode: "CLASSROOM", location: "Training Room, Plant 1", daysAgo: 20, days: 1, hours: 8, cost: 3600, skills: "First Aid, CPR", mandatory: false, hrdf: true }, active.filter((p) => (p.level === "SUP" || p.dept === "HSE") && p.join < addDaysISO(today, -20)), { title: "First Aid & CPR Certificate", issuer: "Demo Medical Training Centre", validYears: 2, prefix: "DEMO-FA", share: 1 });
  await completedProgramme({ title: "PDPA & Data Protection Essentials", category: "Compliance", description: "Personal Data Protection Act 2010 obligations for handling employee, supplier and customer data.", provider: "Internal — HR", trainer: fullName(hrm), mode: "ONLINE", location: "Microsoft Teams", daysAgo: 40, days: 1, hours: 3, cost: 0, skills: "Data Protection, Compliance", mandatory: true, hrdf: false }, joinedBefore(addDaysISO(today, -40)).filter((p) => ["HR", "FIN", "ADMIN", "IT", "SALES", "PROC", "MGMT"].includes(p.dept)));

  // In progress: 5S & Lean for line leaders and supervisors
  const lean = await saveProgramme(hrExec, { title: "5S & Lean Manufacturing Fundamentals", categoryId: cat.get("Quality & Productivity")!, description: "5S, standard work, waste elimination and visual management for front-line leaders.", provider: "Sample Lean Institute", trainer: null, mode: "CLASSROOM", location: "Training Room, Plant 1", startDate: addDaysISO(today, -2), endDate: addDaysISO(today, 3), durationHours: 12, capacity: 20, cost: 7200, skills: "Lean, 5S, Continuous Improvement", isMandatory: false, hrdfClaimable: true, status: "OPEN" });
  const leanSessions = [];
  for (const [k, off] of [-2, 1, 3].entries()) leanSessions.push(await addSession(hrExec, { programmeId: lean.id, title: `Module ${k + 1}`, startsAt: `${addDaysISO(today, off)}T14:00:00+08:00`, endsAt: `${addDaysISO(today, off)}T18:00:00+08:00`, location: "Training Room, Plant 1" }));
  await assignParticipants(hrExec, { programmeId: lean.id, employeeIds: ids(active.filter((p) => (p.pos === "PRD-LL" || p.pos === "PRD-SUP" || p.pos === "ENG-IE") && p.status !== "ON_LEAVE")) });
  for (const en of await db.trainingEnrollment.findMany({ where: { programmeId: lean.id } })) await markSessionAttendance(hrExec, leanSessions[0].id, en.id, rand() < 0.92);
  await db.trainingProgramme.update({ where: { id: lean.id }, data: { status: "IN_PROGRESS" } });

  const leadP = await saveProgramme(hrExec, { title: "First-Time Manager Programme", categoryId: cat.get("Leadership")!, description: "Coaching, delegation, feedback and performance conversations for new people leaders.", provider: "Contoh Leadership Academy", trainer: null, mode: "CLASSROOM", location: "Training Room, Admin Block", startDate: future(14), endDate: future(15), durationHours: 14, capacity: 8, cost: 2400, skills: "Coaching, Delegation, Feedback", isMandatory: false, hrdfClaimable: true, status: "OPEN" });
  await addSession(hrExec, { programmeId: leadP.id, title: "Day 1 — Leading yourself & others", startsAt: `${future(14)}T09:00:00+08:00`, endsAt: `${future(14)}T17:00:00+08:00`, location: "Training Room, Admin Block" });
  await addSession(hrExec, { programmeId: leadP.id, title: "Day 2 — Performance conversations", startsAt: `${future(15)}T09:00:00+08:00`, endsAt: `${future(15)}T17:00:00+08:00`, location: "Training Room, Admin Block" });
  await assignParticipants(hrExec, { programmeId: leadP.id, employeeIds: ids(active.filter((p) => p.pos === "PRD-LL").sort((a, b) => b.join.localeCompare(a.join)).slice(0, 4)) });
  await selfRegister(await ctx(persona("whsup").key), leadP.id);
  const excel = await saveProgramme(hrExec, { title: "Advanced Excel for Business Reporting", categoryId: cat.get("Technical")!, description: "PivotTables, Power Query and dashboard techniques for finance, inventory and production reporting.", provider: "Sample Skills Centre", trainer: null, mode: "HYBRID", location: "Training Room, Admin Block / Online", startDate: future(21), endDate: future(21), durationHours: 7, capacity: 3, cost: 900, skills: "Excel, Data Analysis", isMandatory: false, hrdfClaimable: true, status: "OPEN" });
  await assignParticipants(hrExec, { programmeId: excel.id, employeeIds: ids([persona("fae1"), persona("fae2"), persona("inv"), persona("acc")]) });
  const loto = await saveProgramme(hrExec, { title: "Lockout/Tagout (LOTO) Safety", categoryId: cat.get("Health & Safety")!, description: "Hazardous energy control for maintenance and production technicians.", provider: "Internal — HSE", trainer: null, mode: "CLASSROOM", location: "Maintenance Workshop", startDate: future(28), endDate: future(28), durationHours: 4, capacity: 20, cost: 0, skills: "LOTO, Workplace Safety", isMandatory: true, hrdfClaimable: false, status: "OPEN" });
  await assignParticipants(hrExec, { programmeId: loto.id, employeeIds: ids(active.filter((p) => p.dept === "MAINT" || p.pos === "PRD-TEC")) });
  await saveProgramme(hrExec, { title: "Chemical Handling & Spill Response", categoryId: cat.get("Health & Safety")!, description: "Safe handling, storage and spill response for chemicals used in moulding and finishing (CLASS Regulations).", provider: "Demo Safety Training Sdn Bhd", trainer: null, mode: "CLASSROOM", location: "Training Room, Plant 1", startDate: future(45), endDate: future(45), durationHours: 4, capacity: 25, cost: 1500, skills: "Chemical Safety", isMandatory: true, hrdfClaimable: true, status: "PLANNED" });

  // ── Announcements
  await saveAnnouncement(hrAdmin, { title: "Welcome to TTR PeopleHub", body: "Our HR platform is live for all 185 TTraders colleagues. Clock in and out, apply for leave, view payslips and track your goals — all in one place. Questions? Contact the HR team.", departmentId: null, isPinned: true, expiresAt: null });
  await saveAnnouncement(hrAdmin, { title: "Year-end factory shutdown", body: `Production will stop for planned maintenance from 26 December. Shift rosters for the restart week will be shared by your line leader. Leave during the shutdown is pre-approved for production staff.`, departmentId: null, isPinned: true, expiresAt: `${year}-12-31` });
  await saveAnnouncement(hrAdmin, { title: "Year-end performance reviews", body: `Please complete your ${year} self-assessment by 15 December. Managers, evaluations are due by 31 December.`, departmentId: null, isPinned: false, expiresAt: `${year}-12-31` });
  await saveAnnouncement(hrAdmin, { title: "Line 3 mould changeover", body: "Line 3 will run a mould changeover next week. Operators will be redeployed to Lines 2 and 4 — check your shift assignment in My Attendance.", departmentId: deptId.get("PROD")!, isPinned: false, expiresAt: null });
  await saveAnnouncement(hrAdmin, { title: "Quarterly fire drill", body: "A full-site evacuation drill will be held this month. Follow your area warden to the assembly point at the main car park.", departmentId: null, isPinned: false, expiresAt: null });
  await saveAnnouncement(hrAdmin, { title: "Year-end stock-take", body: "Full warehouse stock-take on the last Saturday of the month. Overtime will be pre-approved for the warehouse team.", departmentId: deptId.get("WH")!, isPinned: false, expiresAt: null });

  await db.systemSetting.update({ where: { key: "leave" }, data: { value: { allowBackdatedDays: 7, autoAllocateOnNewYear: true } } });
  const counts = {
    activeEmployees: await db.employee.count({ where: { status: { in: ["ACTIVE", "PROBATION", "ON_LEAVE"] } } }),
    historical: await db.employee.count({ where: { status: { in: ["RESIGNED", "TERMINATED"] } } }),
    users: await db.user.count(),
    attendance: await db.attendanceRecord.count(),
    overtime: await db.overtimeRecord.count(),
    leaveRequests: await db.leaveRequest.count(),
    payslips: await db.payslip.count(),
    applications: await db.application.count(),
    reviews: await db.performanceReview.count(),
    enrolments: await db.trainingEnrollment.count(),
  };
  console.log(`✔ Demo data ready in ${((Date.now() - t0) / 1000).toFixed(1)}s`, counts);
  console.log(`  Demo password for all demo accounts: ${DEMO_PASSWORD}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
    // Exit explicitly: letting the event loop drain after closing a libSQL client that ran many
    // transactions can crash the native driver on Windows (0xC0000005) after the work is done.
    process.exit(process.exitCode ?? 0);
  });
