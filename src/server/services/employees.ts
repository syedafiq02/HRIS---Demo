import type { z } from "zod";
import { db, type DbOrTx, type Tx } from "@/lib/db";
import { blindIndex, decryptString, encryptString, last4 } from "@/lib/crypto";
import { DomainError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { fromDbDate, todayISO, toDbDate } from "@/lib/time";
import type { EmploymentStatus, Prisma } from "@/generated/prisma/client";
import type {
  bankAccountSchema,
  emergencyContactSchema,
  EmployeeCreateInput,
  employmentChangeSchema,
  EmployeeUpdateInput,
  selfProfileSchema,
  separationSchema,
} from "@/lib/validation/employee";
import { audit, diff } from "../audit";
import { assertCan, can, type AuthContext } from "../auth/context";
import { hashPassword } from "../auth/password";
import { revokeAllSessions } from "../auth/sessions";
import { assertInScope, employeeScopeWhere, resolveScope } from "../auth/scope";
import { notify, userIdOfEmployee, userIdsWithPermission } from "../notify";
import { randomToken } from "@/lib/crypto";

export const EMPLOYEE_VIEW = { all: "employee.view.all", team: "employee.view.team" } as const;

export const ACTIVE_STATUSES: EmploymentStatus[] = ["ACTIVE", "PROBATION", "ON_LEAVE"];

export function fullName(e: { firstName: string; lastName: string; preferredName?: string | null }) {
  return `${e.firstName} ${e.lastName}`;
}

// ─────────────────────────── Directory ───────────────────────────

export type EmployeeListFilters = {
  q?: string;
  departmentId?: string;
  status?: string;
  employmentType?: string;
  page: number;
  pageSize: number;
};

export async function listEmployees(ctx: AuthContext, f: EmployeeListFilters) {
  const scope = await resolveScope(ctx, EMPLOYEE_VIEW, { includeSelf: false });
  if (scope.kind === "ids" && scope.ids.length === 0) return { rows: [], total: 0 };
  const where: Prisma.EmployeeWhereInput = {
    deletedAt: null,
    ...employeeScopeWhere(scope),
    ...(f.departmentId ? { departmentId: f.departmentId } : {}),
    ...(f.status ? { status: f.status as EmploymentStatus } : {}),
    ...(f.employmentType ? { employmentType: f.employmentType as Prisma.EmployeeWhereInput["employmentType"] } : {}),
    ...(f.q
      ? {
          OR: [
            { firstName: { contains: f.q } },
            { lastName: { contains: f.q } },
            { employeeNo: { contains: f.q } },
            { workEmail: { contains: f.q } },
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    db.employee.findMany({
      where,
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
      select: {
        id: true,
        employeeNo: true,
        firstName: true,
        lastName: true,
        workEmail: true,
        phone: true,
        status: true,
        employmentType: true,
        joinDate: true,
        department: { select: { name: true } },
        position: { select: { title: true } },
        manager: { select: { firstName: true, lastName: true } },
      },
    }),
    db.employee.count({ where }),
  ]);
  return { rows, total };
}

// ─────────────────────────── Profile ───────────────────────────

export async function getEmployeeProfile(ctx: AuthContext, employeeId: string) {
  const isSelf = ctx.employeeId === employeeId;
  if (!isSelf) await assertInScope(ctx, employeeId, EMPLOYEE_VIEW);
  const e = await db.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    include: {
      department: { select: { id: true, name: true } },
      position: { select: { id: true, title: true, grade: true } },
      manager: { select: { id: true, firstName: true, lastName: true, employeeNo: true } },
      workSchedule: { select: { id: true, name: true } },
      user: { select: { id: true, email: true, isActive: true, lastLoginAt: true, roles: { select: { role: { select: { name: true } } } } } },
      emergencyContacts: { orderBy: { createdAt: "asc" } },
      bankAccounts: { orderBy: { createdAt: "desc" }, select: { id: true, bankName: true, accountLast4: true, accountHolder: true, isPrimary: true } },
      employmentRecords: { orderBy: [{ effectiveDate: "desc" }, { createdAt: "desc" }] },
      contracts: { orderBy: { startDate: "desc" } },
      separations: { orderBy: { createdAt: "desc" } },
      checklistTasks: { orderBy: [{ kind: "asc" }, { sortOrder: "asc" }] },
      directReports: { where: { deletedAt: null }, select: { id: true, firstName: true, lastName: true, employeeNo: true, status: true } },
    },
  });
  if (!e) throw new NotFoundError("Employee");
  const hr = can(ctx, "employee.view.all");
  const showStatutory = isSelf || hr;
  return {
    employee: {
      ...e,
      // never send ciphertext to the client
      icNumberEnc: undefined,
      passportNoEnc: undefined,
      taxNumberEnc: undefined,
      icNumberHash: undefined,
      epfNumber: showStatutory ? e.epfNumber : null,
      socsoNumber: showStatutory ? e.socsoNumber : null,
      bankAccounts: showStatutory ? e.bankAccounts : [],
      childReliefAmount: Number(e.childReliefAmount),
      zakatMonthly: showStatutory ? Number(e.zakatMonthly) : 0,
      epfEmployeeRateOverride: e.epfEmployeeRateOverride === null ? null : Number(e.epfEmployeeRateOverride),
    },
    access: {
      isSelf,
      canEdit: can(ctx, "employee.update"),
      canLifecycle: can(ctx, "employee.lifecycle"),
      canRevealSensitive: isSelf || can(ctx, "employee.sensitive.view"),
      canManageDocuments: can(ctx, "employee.documents.manage"),
      canViewPayroll: can(ctx, "payroll.view") || isSelf,
      canManageSalary: can(ctx, "salary.manage"),
      showStatutory,
      isHr: hr,
    },
  };
}

export type SensitiveField = "icNumber" | "passportNo" | "taxNumber" | "bankAccount";

/** Decrypt a sensitive identifier for display. Every reveal is audit-logged. */
export async function revealSensitive(ctx: AuthContext, employeeId: string, field: SensitiveField, bankAccountId?: string) {
  const isSelf = ctx.employeeId === employeeId;
  if (!isSelf) assertCan(ctx, "employee.sensitive.view");
  let value: string | null = null;
  if (field === "bankAccount") {
    const acct = await db.employeeBankAccount.findFirst({ where: { id: bankAccountId, employeeId } });
    value = acct ? decryptString(acct.accountNoEnc) : null;
  } else {
    const e = await db.employee.findFirst({ where: { id: employeeId }, select: { icNumberEnc: true, passportNoEnc: true, taxNumberEnc: true } });
    if (!e) throw new NotFoundError("Employee");
    const enc = field === "icNumber" ? e.icNumberEnc : field === "passportNo" ? e.passportNoEnc : e.taxNumberEnc;
    value = enc ? decryptString(enc) : null;
  }
  await audit(db, ctx, { category: "SECURITY", action: "SENSITIVE_VIEWED", entityType: "Employee", entityId: employeeId, summary: `Revealed ${field}${isSelf ? " (own record)" : ""}` });
  return value;
}

// ─────────────────────────── Create / Update ───────────────────────────

/**
 * Next sequential employee ID in the company convention `TTR-EMP-0001`.
 * Legacy `TTR-0001` numbers (earlier releases) are taken into account so numbering never collides.
 */
async function nextEmployeeNo(tx: Tx): Promise<string> {
  // Take SQLite's write lock before reading, so concurrent hires can't pick the same number.
  await tx.$executeRaw`UPDATE employees SET id = id WHERE id = ''`;
  const rows = await tx.employee.findMany({ where: { employeeNo: { startsWith: "TTR-" } }, select: { employeeNo: true } });
  let max = 0;
  for (const { employeeNo } of rows) {
    const m = /^TTR-(?:EMP-)?([0-9]+)$/.exec(employeeNo);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `TTR-EMP-${String(max + 1).padStart(4, "0")}`;
}

function sensitiveColumns(input: { icNumber?: string | null; passportNo?: string | null; taxNumber?: string | null }) {
  return {
    icNumberEnc: input.icNumber ? encryptString(input.icNumber) : null,
    icNumberHash: input.icNumber ? blindIndex(input.icNumber) : null,
    icNumberLast4: input.icNumber ? last4(input.icNumber) : null,
    passportNoEnc: input.passportNo ? encryptString(input.passportNo) : null,
    passportLast4: input.passportNo ? last4(input.passportNo) : null,
    taxNumberEnc: input.taxNumber ? encryptString(input.taxNumber) : null,
    taxNumberLast4: input.taxNumber ? last4(input.taxNumber) : null,
  };
}

function profileColumns(i: EmployeeUpdateInput | EmployeeCreateInput) {
  return {
    firstName: i.firstName,
    lastName: i.lastName,
    preferredName: i.preferredName,
    gender: i.gender,
    dateOfBirth: toDbDate(i.dateOfBirth),
    nationality: i.nationality,
    citizenship: i.citizenship,
    maritalStatus: i.maritalStatus,
    workEmail: i.workEmail,
    personalEmail: i.personalEmail,
    phone: i.phone,
    addressLine1: i.addressLine1,
    addressLine2: i.addressLine2,
    city: i.city,
    state: i.state,
    postcode: i.postcode,
    departmentId: i.departmentId,
    positionId: i.positionId,
    managerId: i.managerId,
    workScheduleId: i.workScheduleId,
    employmentType: i.employmentType,
    joinDate: toDbDate(i.joinDate),
    probationEndDate: i.probationEndDate ? toDbDate(i.probationEndDate) : null,
    contractEndDate: i.contractEndDate ? toDbDate(i.contractEndDate) : null,
    epfNumber: i.epfNumber,
    socsoNumber: i.socsoNumber,
    taxResident: i.taxResident,
    spouseWorking: i.spouseWorking,
    childrenCount: i.childrenCount,
    childReliefAmount: i.childReliefAmount.toFixed(2),
    disabledSelf: i.disabledSelf,
    disabledSpouse: i.disabledSpouse,
    zakatMonthly: i.zakatMonthly.toFixed(2),
    epfEmployeeRateOverride: i.epfEmployeeRateOverride === null ? null : i.epfEmployeeRateOverride.toFixed(2),
    eisExempt: i.eisExempt,
  };
}

const ONBOARDING_TEMPLATE = [
  { title: "Collect signed offer letter & employment contract", owner: "HR" },
  { title: "Verify MyKad / passport and statutory numbers (EPF, SOCSO, tax)", owner: "HR" },
  { title: "Register employee with EPF, SOCSO and EIS", owner: "HR" },
  { title: "Collect bank account details for payroll", owner: "HR" },
  { title: "Prepare workstation, laptop and system accounts", owner: "IT" },
  { title: "Assign buddy and schedule orientation", owner: "Manager" },
  { title: "Complete mandatory compliance training", owner: "Employee" },
  { title: "Set probation goals", owner: "Manager" },
];

const OFFBOARDING_TEMPLATE = [
  { title: "Acknowledge resignation / issue termination letter", owner: "HR" },
  { title: "Handover of duties and documents", owner: "Manager" },
  { title: "Return laptop, access card and company property", owner: "IT" },
  { title: "Revoke system access on last working day", owner: "IT" },
  { title: "Settle final pay, leave encashment and claims", owner: "HR" },
  { title: "Conduct exit interview", owner: "HR" },
  { title: "Issue service letter and EA form", owner: "HR" },
];

export async function createEmployee(ctx: AuthContext, input: EmployeeCreateInput) {
  assertCan(ctx, "employee.create");
  if (input.basicSalary && !can(ctx, "salary.manage")) throw new ForbiddenError("You may not set salary information.");
  if (input.createAccount && (input.accountRole === "HR_ADMIN" || input.accountRole === "HR_EXECUTIVE") && !can(ctx, "role.manage")) throw new ForbiddenError("Only administrators can grant HR access.");

  return db.$transaction(async (tx) => {
    if (input.icNumber) {
      const dup = await tx.employee.findUnique({ where: { icNumberHash: blindIndex(input.icNumber) } });
      if (dup) throw new DomainError("An employee with this MyKad number already exists.");
    }
    const employeeNo = await nextEmployeeNo(tx);
    const employee = await tx.employee.create({
      data: { employeeNo, status: input.status, ...profileColumns(input), ...sensitiveColumns(input) },
      include: { department: true, position: true, manager: true },
    });
    await tx.employmentRecord.create({
      data: {
        employeeId: employee.id,
        effectiveDate: employee.joinDate,
        changeType: "HIRE",
        departmentName: employee.department?.name,
        positionTitle: employee.position?.title,
        managerName: employee.manager ? fullName(employee.manager) : null,
        employmentType: employee.employmentType,
        status: employee.status,
        remarks: "New hire",
        createdById: ctx.userId,
      },
    });
    if (input.employmentType === "CONTRACT" || input.contractEndDate) {
      await tx.employeeContract.create({
        data: { employeeId: employee.id, contractType: input.employmentType, title: `${input.employmentType} employment contract`, startDate: employee.joinDate, endDate: employee.contractEndDate },
      });
    }
    await tx.checklistTask.createMany({
      data: ONBOARDING_TEMPLATE.map((t, i) => ({ employeeId: employee.id, kind: "ONBOARDING" as const, title: t.title, owner: t.owner, sortOrder: i, dueDate: employee.joinDate })),
    });
    if (input.basicSalary) {
      await tx.salaryStructure.create({
        data: { employeeId: employee.id, effectiveFrom: employee.joinDate, basicSalary: input.basicSalary.toFixed(2), reason: "Starting salary", createdById: ctx.userId },
      });
    }
    let tempPassword: string | null = null;
    if (input.createAccount) {
      const existing = await tx.user.findUnique({ where: { email: input.workEmail } });
      if (existing) throw new DomainError("A user account with this work email already exists.");
      tempPassword = `Ph-${randomToken(9)}9a`;
      const role = await tx.role.findUniqueOrThrow({ where: { key: input.accountRole } });
      await tx.user.create({
        data: {
          email: input.workEmail,
          name: fullName(employee),
          passwordHash: await hashPassword(tempPassword),
          mustChangePassword: true,
          employeeId: employee.id,
          roles: { create: { roleId: role.id } },
        },
      });
    }
    await audit(tx, ctx, { action: "EMPLOYEE_CREATED", entityType: "Employee", entityId: employee.id, summary: `Created employee ${employeeNo} ${fullName(employee)}` });
    if (employee.managerId) {
      await notify(tx, [await userIdOfEmployee(tx, employee.managerId)], {
        type: "GENERAL",
        title: "New team member",
        body: `${fullName(employee)} joins your team on ${fromDbDate(employee.joinDate)}.`,
        link: `/employees/${employee.id}`,
      });
    }
    return { id: employee.id, employeeNo, tempPassword };
  });
}

export async function updateEmployee(ctx: AuthContext, input: EmployeeUpdateInput, sensitive: { icNumber?: string | null; passportNo?: string | null; taxNumber?: string | null }) {
  assertCan(ctx, "employee.update");
  if (input.managerId === input.id) throw new DomainError("An employee cannot report to themselves.");
  return db.$transaction(async (tx) => {
    const before = await tx.employee.findFirst({ where: { id: input.id, deletedAt: null } });
    if (!before) throw new NotFoundError("Employee");
    const data: Prisma.EmployeeUpdateInput = { ...profileColumnsForUpdate(input) };
    // Sensitive identifiers: only overwrite when a new value is supplied (blank = keep).
    if (sensitive.icNumber) {
      const hash = blindIndex(sensitive.icNumber);
      const dup = await tx.employee.findFirst({ where: { icNumberHash: hash, id: { not: input.id } } });
      if (dup) throw new DomainError("Another employee already has this MyKad number.");
      Object.assign(data, { icNumberEnc: encryptString(sensitive.icNumber), icNumberHash: hash, icNumberLast4: last4(sensitive.icNumber) });
    }
    if (sensitive.passportNo) Object.assign(data, { passportNoEnc: encryptString(sensitive.passportNo), passportLast4: last4(sensitive.passportNo) });
    if (sensitive.taxNumber) Object.assign(data, { taxNumberEnc: encryptString(sensitive.taxNumber), taxNumberLast4: last4(sensitive.taxNumber) });
    const after = await tx.employee.update({ where: { id: input.id }, data });
    await tx.user.updateMany({ where: { employeeId: input.id }, data: { name: fullName(after) } });
    const changes = diff(before as unknown as Record<string, unknown>, after as unknown as Record<string, unknown>);
    delete changes.updatedAt;
    await audit(tx, ctx, { action: "EMPLOYEE_UPDATED", entityType: "Employee", entityId: input.id, summary: `Updated ${fullName(after)} (${Object.keys(changes).length} field(s))`, changes });
    return after;
  });
}

function profileColumnsForUpdate(i: EmployeeUpdateInput): Prisma.EmployeeUpdateInput {
  const c = profileColumns(i);
  const { departmentId, positionId, managerId, workScheduleId, ...rest } = c;
  return {
    ...rest,
    department: departmentId ? { connect: { id: departmentId } } : { disconnect: true },
    position: positionId ? { connect: { id: positionId } } : { disconnect: true },
    manager: managerId ? { connect: { id: managerId } } : { disconnect: true },
    workSchedule: workScheduleId ? { connect: { id: workScheduleId } } : { disconnect: true },
  };
}

export async function updateSelfProfile(ctx: AuthContext, input: z.infer<typeof selfProfileSchema>) {
  assertCan(ctx, "profile.update_self");
  if (!ctx.employeeId) throw new ForbiddenError("Your account is not linked to an employee record.");
  const before = await db.employee.findUniqueOrThrow({ where: { id: ctx.employeeId } });
  const after = await db.employee.update({ where: { id: ctx.employeeId }, data: input });
  await audit(db, ctx, { action: "PROFILE_SELF_UPDATED", entityType: "Employee", entityId: ctx.employeeId, summary: "Updated own contact details", changes: diff(before as never, after as never) });
}

// ─────────────────────────── Emergency contacts & bank ───────────────────────────

async function assertSelfOrHr(ctx: AuthContext, employeeId: string, hrPermission: "employee.update" = "employee.update") {
  if (ctx.employeeId === employeeId) return;
  assertCan(ctx, hrPermission);
}

export async function saveEmergencyContact(ctx: AuthContext, input: z.infer<typeof emergencyContactSchema>) {
  await assertSelfOrHr(ctx, input.employeeId);
  const { id, ...data } = input;
  const rec = id
    ? await db.employeeEmergencyContact.update({ where: { id, employeeId: input.employeeId }, data })
    : await db.employeeEmergencyContact.create({ data });
  await audit(db, ctx, { action: id ? "EMERGENCY_CONTACT_UPDATED" : "EMERGENCY_CONTACT_ADDED", entityType: "Employee", entityId: input.employeeId, summary: `${id ? "Updated" : "Added"} emergency contact ${input.name}` });
  return rec;
}

export async function deleteEmergencyContact(ctx: AuthContext, id: string) {
  const rec = await db.employeeEmergencyContact.findUnique({ where: { id } });
  if (!rec) throw new NotFoundError("Emergency contact");
  await assertSelfOrHr(ctx, rec.employeeId);
  await db.employeeEmergencyContact.delete({ where: { id } });
  await audit(db, ctx, { action: "EMERGENCY_CONTACT_REMOVED", entityType: "Employee", entityId: rec.employeeId, summary: `Removed emergency contact ${rec.name}` });
}

export async function addBankAccount(ctx: AuthContext, input: z.infer<typeof bankAccountSchema>) {
  assertCan(ctx, "employee.update");
  assertCan(ctx, "employee.sensitive.view");
  return db.$transaction(async (tx) => {
    await tx.employeeBankAccount.updateMany({ where: { employeeId: input.employeeId }, data: { isPrimary: false } });
    const acct = await tx.employeeBankAccount.create({
      data: {
        employeeId: input.employeeId,
        bankName: input.bankName,
        accountNoEnc: encryptString(input.accountNo.replace(/-/g, "")),
        accountLast4: last4(input.accountNo),
        accountHolder: input.accountHolder,
        isPrimary: true,
      },
    });
    await audit(tx, ctx, { category: "SECURITY", action: "BANK_ACCOUNT_CHANGED", entityType: "Employee", entityId: input.employeeId, summary: `Set primary bank account at ${input.bankName} (••••${acct.accountLast4})` });
    return acct;
  });
}

// ─────────────────────────── Lifecycle ───────────────────────────

export async function recordEmploymentChange(ctx: AuthContext, input: z.infer<typeof employmentChangeSchema>) {
  assertCan(ctx, "employee.lifecycle");
  if (input.managerId === input.employeeId) throw new DomainError("An employee cannot report to themselves.");
  return db.$transaction(async (tx) => {
    const e = await tx.employee.findFirst({ where: { id: input.employeeId, deletedAt: null } });
    if (!e) throw new NotFoundError("Employee");
    if (e.status === "RESIGNED" || e.status === "TERMINATED") throw new DomainError("Separated employees cannot be changed. Rehire them first.");
    const data: Prisma.EmployeeUncheckedUpdateInput = {};
    if (input.departmentId) data.departmentId = input.departmentId;
    if (input.positionId) data.positionId = input.positionId;
    if (input.managerId) data.managerId = input.managerId;
    if (input.employmentType) data.employmentType = input.employmentType;
    if (input.contractEndDate) data.contractEndDate = toDbDate(input.contractEndDate);
    if (input.changeType === "CONFIRMATION") {
      data.status = "ACTIVE";
      data.confirmationDate = toDbDate(input.effectiveDate);
    } else if (input.status) data.status = input.status;
    const after = await tx.employee.update({ where: { id: e.id }, data, include: { department: true, position: true, manager: true } });
    await tx.employmentRecord.create({
      data: {
        employeeId: e.id,
        effectiveDate: toDbDate(input.effectiveDate),
        changeType: input.changeType,
        departmentName: after.department?.name,
        positionTitle: after.position?.title,
        managerName: after.manager ? fullName(after.manager) : null,
        employmentType: after.employmentType,
        status: after.status,
        remarks: input.remarks,
        createdById: ctx.userId,
      },
    });
    if (input.changeType === "CONTRACT_RENEWAL" && input.contractEndDate) {
      await tx.employeeContract.updateMany({ where: { employeeId: e.id, status: "ACTIVE" }, data: { status: "RENEWED" } });
      await tx.employeeContract.create({
        data: { employeeId: e.id, contractType: after.employmentType, title: "Contract renewal", startDate: toDbDate(input.effectiveDate), endDate: toDbDate(input.contractEndDate), notes: input.remarks },
      });
    }
    await audit(tx, ctx, { category: "WORKFLOW", action: `EMPLOYMENT_${input.changeType}`, entityType: "Employee", entityId: e.id, summary: `${input.changeType.replace(/_/g, " ").toLowerCase()} for ${fullName(e)} effective ${input.effectiveDate}`, changes: diff(e as never, after as never) });
    return after;
  });
}

export async function createSeparation(ctx: AuthContext, input: z.infer<typeof separationSchema>) {
  const isSelf = ctx.employeeId === input.employeeId;
  if (isSelf) {
    if (input.type !== "RESIGNATION") throw new ForbiddenError("You can only submit your own resignation.");
  } else assertCan(ctx, "employee.lifecycle");
  return db.$transaction(async (tx) => {
    const e = await tx.employee.findFirst({ where: { id: input.employeeId, deletedAt: null } });
    if (!e) throw new NotFoundError("Employee");
    if (!ACTIVE_STATUSES.includes(e.status)) throw new DomainError("This employee is already separated.");
    const open = await tx.separation.findFirst({ where: { employeeId: e.id, status: { in: ["PENDING", "APPROVED"] } } });
    if (open) throw new DomainError("There is already an open separation record for this employee.");
    const sep = await tx.separation.create({
      data: {
        employeeId: e.id,
        type: input.type,
        noticeDate: toDbDate(input.noticeDate),
        lastWorkingDate: toDbDate(input.lastWorkingDate),
        reason: input.reason,
        status: isSelf ? "PENDING" : "APPROVED",
        decidedById: isSelf ? null : ctx.userId,
        decidedAt: isSelf ? null : new Date(),
        createdById: ctx.userId,
      },
    });
    if (!isSelf) await createOffboardingTasks(tx, e.id, input.lastWorkingDate);
    await audit(tx, ctx, { category: "WORKFLOW", action: "SEPARATION_CREATED", entityType: "Employee", entityId: e.id, summary: `${input.type} recorded for ${fullName(e)}, last day ${input.lastWorkingDate}` });
    const hr = await userIdsWithPermission(tx, "employee.lifecycle", ctx.userId);
    await notify(tx, [...hr, await userIdOfEmployee(tx, e.managerId)], {
      type: "SEPARATION",
      title: isSelf ? "Resignation submitted" : "Separation recorded",
      body: `${fullName(e)} — ${input.type.toLowerCase().replace("_", " ")}, last working day ${input.lastWorkingDate}.`,
      link: `/employees/${e.id}?tab=lifecycle`,
    });
    return sep;
  });
}

async function createOffboardingTasks(tx: Tx, employeeId: string, lastDay: string) {
  const exists = await tx.checklistTask.count({ where: { employeeId, kind: "OFFBOARDING", completedAt: null } });
  if (exists) return;
  await tx.checklistTask.createMany({
    data: OFFBOARDING_TEMPLATE.map((t, i) => ({ employeeId, kind: "OFFBOARDING" as const, title: t.title, owner: t.owner, sortOrder: i, dueDate: toDbDate(lastDay) })),
  });
}

export async function decideSeparation(ctx: AuthContext, id: string, approve: boolean, note: string | null) {
  assertCan(ctx, "employee.lifecycle");
  return db.$transaction(async (tx) => {
    const sep = await tx.separation.findUnique({ where: { id }, include: { employee: true } });
    if (!sep) throw new NotFoundError("Separation");
    if (sep.status !== "PENDING") throw new DomainError("Only pending separations can be decided.");
    await tx.separation.update({ where: { id }, data: { status: approve ? "APPROVED" : "REJECTED", decidedById: ctx.userId, decidedAt: new Date(), decisionNote: note } });
    if (approve) await createOffboardingTasks(tx, sep.employeeId, fromDbDate(sep.lastWorkingDate));
    await audit(tx, ctx, { category: "WORKFLOW", action: approve ? "SEPARATION_APPROVED" : "SEPARATION_REJECTED", entityType: "Employee", entityId: sep.employeeId, summary: `${approve ? "Accepted" : "Rejected"} separation of ${fullName(sep.employee)}` });
    await notify(tx, [await userIdOfEmployee(tx, sep.employeeId)], {
      type: "SEPARATION",
      title: approve ? "Resignation accepted" : "Resignation not accepted",
      body: approve ? `Your last working day is ${fromDbDate(sep.lastWorkingDate)}.` : (note ?? "Please speak to HR."),
      link: "/account",
    });
  });
}

/** Finalise a separation: sets status, exit date, closes access. Historical data is retained. */
export async function completeSeparation(ctx: AuthContext, id: string, exitInterviewNotes: string | null) {
  assertCan(ctx, "employee.lifecycle");
  const userToRevoke = await db.$transaction(async (tx) => {
    const sep = await tx.separation.findUnique({ where: { id }, include: { employee: true } });
    if (!sep) throw new NotFoundError("Separation");
    if (sep.status !== "APPROVED") throw new DomainError("Only accepted separations can be completed.");
    const status: EmploymentStatus = sep.type === "TERMINATION" ? "TERMINATED" : "RESIGNED";
    await tx.separation.update({ where: { id }, data: { status: "COMPLETED", exitInterviewNotes } });
    await tx.employee.update({ where: { id: sep.employeeId }, data: { status, exitDate: sep.lastWorkingDate } });
    await tx.employeeContract.updateMany({ where: { employeeId: sep.employeeId, status: "ACTIVE" }, data: { status: "TERMINATED" } });
    await tx.employee.updateMany({ where: { managerId: sep.employeeId }, data: { managerId: sep.employee.managerId } });
    await tx.department.updateMany({ where: { headId: sep.employeeId }, data: { headId: null } });
    await tx.employmentRecord.create({
      data: {
        employeeId: sep.employeeId,
        effectiveDate: sep.lastWorkingDate,
        changeType: sep.type === "TERMINATION" ? "TERMINATION" : "RESIGNATION",
        status,
        remarks: `${sep.type}: ${sep.reason}`,
        createdById: ctx.userId,
      },
    });
    const user = await tx.user.findFirst({ where: { employeeId: sep.employeeId } });
    if (user) await tx.user.update({ where: { id: user.id }, data: { isActive: false } });
    await audit(tx, ctx, { category: "WORKFLOW", action: "SEPARATION_COMPLETED", entityType: "Employee", entityId: sep.employeeId, summary: `Completed separation of ${fullName(sep.employee)} (${status}); user access disabled` });
    return user?.id ?? null;
  });
  if (userToRevoke) await revokeAllSessions(userToRevoke);
}

export async function toggleChecklistTask(ctx: AuthContext, taskId: string, done: boolean) {
  const task = await db.checklistTask.findUnique({ where: { id: taskId } });
  if (!task) throw new NotFoundError("Task");
  assertCan(ctx, "employee.lifecycle");
  await db.checklistTask.update({ where: { id: taskId }, data: { completedAt: done ? new Date() : null, completedById: done ? ctx.userId : null } });
  await audit(db, ctx, { category: "WORKFLOW", action: done ? "CHECKLIST_DONE" : "CHECKLIST_REOPENED", entityType: "Employee", entityId: task.employeeId, summary: `${task.kind.toLowerCase()} task "${task.title}" ${done ? "completed" : "reopened"}` });
}

// ─────────────────────────── Documents ───────────────────────────

export async function listDocuments(ctx: AuthContext, employeeId: string) {
  if (ctx.employeeId !== employeeId) assertCan(ctx, "employee.documents.manage");
  return db.employeeDocument.findMany({
    where: { employeeId, deletedAt: null },
    orderBy: { createdAt: "desc" },
    include: { file: { select: { originalName: true, mimeType: true, sizeBytes: true } } },
  });
}

export async function addDocument(
  ctx: AuthContext,
  input: { employeeId: string; category: string; title: string; expiryDate: string | null; fileId: string },
  client: DbOrTx = db,
) {
  assertCan(ctx, "employee.documents.manage");
  const doc = await client.employeeDocument.create({
    data: {
      employeeId: input.employeeId,
      category: input.category as Prisma.EmployeeDocumentCreateInput["category"],
      title: input.title,
      expiryDate: input.expiryDate ? toDbDate(input.expiryDate) : null,
      fileId: input.fileId,
      uploadedById: ctx.userId,
    },
  });
  await audit(client, ctx, { action: "DOCUMENT_UPLOADED", entityType: "Employee", entityId: input.employeeId, summary: `Uploaded document "${input.title}" (${input.category})` });
  return doc;
}

export async function removeDocument(ctx: AuthContext, documentId: string) {
  assertCan(ctx, "employee.documents.manage");
  const doc = await db.employeeDocument.findUnique({ where: { id: documentId } });
  if (!doc) throw new NotFoundError("Document");
  await db.employeeDocument.update({ where: { id: documentId }, data: { deletedAt: new Date() } });
  await audit(db, ctx, { action: "DOCUMENT_ARCHIVED", entityType: "Employee", entityId: doc.employeeId, summary: `Archived document "${doc.title}"` });
}

/** Authorisation for downloading a stored file, by purpose. */
export async function assertCanReadFile(ctx: AuthContext, fileId: string): Promise<void> {
  const f = await db.fileMetadata.findFirst({
    where: { id: fileId, deletedAt: null },
    include: { employeeDocument: true, leaveRequests: { select: { employeeId: true } }, candidateResume: true, certificate: true },
  });
  if (!f) throw new NotFoundError("File");
  if (f.purpose === "COMPANY_LOGO") return;
  const owner = f.ownerEmployeeId ?? f.employeeDocument?.employeeId ?? f.certificate?.employeeId ?? f.leaveRequests[0]?.employeeId ?? null;
  if (owner && owner === ctx.employeeId) return;
  if (f.employeeDocument && can(ctx, "employee.documents.manage")) return;
  if (f.candidateResume && can(ctx, "recruitment.view")) return;
  if (f.certificate && (can(ctx, "training.manage") || can(ctx, "employee.documents.manage"))) return;
  if (f.leaveRequests.length && owner) {
    if (can(ctx, "leave.view.all")) return;
    await assertInScope(ctx, owner, { team: "leave.approve.team" });
    return;
  }
  throw new ForbiddenError();
}

export function employmentAgeDays(joinDate: Date) {
  const days = Math.floor((toDbDate(todayISO()).getTime() - joinDate.getTime()) / 86_400_000);
  return Math.max(0, days);
}
