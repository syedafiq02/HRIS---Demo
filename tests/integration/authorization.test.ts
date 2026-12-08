import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { ForbiddenError } from "@/lib/errors";
import { can } from "@/server/auth/context";
import { managedEmployeeIds } from "@/server/auth/scope";
import { getEmployeeProfile, listEmployees, revealSensitive } from "@/server/services/employees";
import { getPayslipDetail, myPayslips, createRun } from "@/server/services/payroll";
import { listAuditLogs, saveUser } from "@/server/services/admin";
import { parseFilters, runReport, visibleReports } from "@/server/services/reports";
import { as, employeeIdOf, USERS } from "./helpers";

describe("role-based access control", () => {
  it("gives each role the expected capabilities", async () => {
    const [sa, hr, mgr, emp] = await Promise.all([as(USERS.superAdmin), as(USERS.hrAdmin), as(USERS.manager), as(USERS.employee)]);
    expect(can(sa, "user.manage") && can(sa, "role.manage") && can(sa, "audit.view")).toBe(true);
    // Segregation of duties: the system administrator cannot see salaries or decrypt identifiers.
    expect(can(sa, "payroll.view")).toBe(false);
    expect(can(sa, "employee.sensitive.view")).toBe(false);
    expect(can(hr, "payroll.process") && can(hr, "payroll.approve") && can(hr, "employee.sensitive.view")).toBe(true);
    expect(can(hr, "role.manage")).toBe(false);
    expect(can(mgr, "leave.approve.team") && can(mgr, "employee.view.team")).toBe(true);
    expect(can(mgr, "employee.view.all") || can(mgr, "payroll.view")).toBe(false);
    expect(can(emp, "leave.apply") && can(emp, "payslip.view.self") && can(emp, "attendance.clock")).toBe(true);
    expect(can(emp, "employee.view.team") || can(emp, "leave.approve.team") || can(emp, "reports.hr")).toBe(false);
  });

  it("separates HR Executive (operational) from HR Admin (approvals and configuration)", async () => {
    const [hr, exec] = await Promise.all([as(USERS.hrAdmin), as(USERS.hrExec)]);
    expect(exec.roles).toEqual(["HR_EXECUTIVE"]);
    for (const p of ["employee.view.all", "employee.update", "attendance.manage", "leave.approve.hr", "payroll.process", "recruitment.manage", "training.manage"] as const) expect(can(exec, p)).toBe(true);
    for (const p of ["payroll.approve", "payroll.configure", "salary.manage", "employee.lifecycle", "employee.sensitive.view", "org.manage", "leave.configure", "leave.balance.adjust", "attendance.configure", "performance.manage", "role.manage", "user.manage"] as const) {
      expect(can(exec, p)).toBe(false);
      if (p !== "role.manage" && p !== "user.manage") expect(can(hr, p)).toBe(true);
    }
    // HR Executive can open any profile but cannot decrypt identifiers.
    await expect(revealSensitive(exec, await employeeIdOf(USERS.linePeer), "icNumber")).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listEmployees(exec, { page: 1, pageSize: 10 })).total).toBeGreaterThanOrEqual(185);
  });

  it("scopes the Production Manager to the whole Production department only", async () => {
    const team = await managedEmployeeIds(await employeeIdOf(USERS.manager));
    const depts = await db.employee.groupBy({ by: ["departmentId"], where: { id: { in: team } } });
    expect(depts).toHaveLength(1);
    expect((await db.department.findUniqueOrThrow({ where: { id: depts[0].departmentId! } })).code).toBe("PROD");
    expect(team).not.toContain(await employeeIdOf(USERS.opsStaff));
  });

  it("scopes a manager to their team and excludes themselves", async () => {
    const mgrEmp = await employeeIdOf(USERS.manager);
    const team = await managedEmployeeIds(mgrEmp);
    expect(team).toContain(await employeeIdOf(USERS.employee));
    expect(team).toContain(await employeeIdOf(USERS.linePeer));
    expect(team).not.toContain(mgrEmp);
    expect(team).not.toContain(await employeeIdOf(USERS.engineer));

    const ctx = await as(USERS.manager);
    const list = await listEmployees(ctx, { page: 1, pageSize: 100 });
    expect(list.total).toBe(team.length);
    await expect(getEmployeeProfile(ctx, await employeeIdOf(USERS.engineer))).rejects.toBeInstanceOf(ForbiddenError);
    const teamProfile = await getEmployeeProfile(ctx, await employeeIdOf(USERS.employee));
    // Managers see work details but not statutory/bank data of reports.
    expect(teamProfile.employee.bankAccounts).toEqual([]);
    expect(teamProfile.employee.epfNumber).toBeNull();
    expect(teamProfile.access.canRevealSensitive).toBe(false);
  });

  it("prevents an employee from reading colleagues' records", async () => {
    const ctx = await as(USERS.employee);
    const list = await listEmployees(ctx, { page: 1, pageSize: 50 });
    expect(list.rows).toEqual([]);
    await expect(getEmployeeProfile(ctx, await employeeIdOf(USERS.linePeer))).rejects.toThrow();
    await expect(revealSensitive(ctx, await employeeIdOf(USERS.linePeer), "icNumber")).rejects.toBeInstanceOf(ForbiddenError);
    // …but can see their own profile, including their own identifiers.
    const own = await getEmployeeProfile(ctx, ctx.employeeId!);
    expect(own.access.isSelf).toBe(true);
    expect(await revealSensitive(ctx, ctx.employeeId!, "icNumber")).toMatch(/^\d{6}-99-\d{4}$/);
  });

  it("never returns ciphertext or blind indexes in profile responses", async () => {
    const ctx = await as(USERS.hrAdmin);
    const p = await getEmployeeProfile(ctx, await employeeIdOf(USERS.employee));
    const json = JSON.stringify(p);
    expect(json).not.toMatch(/v1:[A-Za-z0-9+/=]+:/);
    expect(p.employee.icNumberEnc).toBeUndefined();
    expect(p.employee.icNumberHash).toBeUndefined();
  });

  it("audits every reveal of a sensitive identifier", async () => {
    const ctx = await as(USERS.hrAdmin);
    const target = await employeeIdOf(USERS.linePeer);
    const before = await db.auditLog.count({ where: { action: "SENSITIVE_VIEWED", entityId: target } });
    await revealSensitive(ctx, target, "taxNumber");
    expect(await db.auditLog.count({ where: { action: "SENSITIVE_VIEWED", entityId: target } })).toBe(before + 1);
    // The audit entry never contains the decrypted value.
    const last = await db.auditLog.findFirstOrThrow({ where: { action: "SENSITIVE_VIEWED", entityId: target }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(last)).not.toMatch(/SG \d+/);
  });

  it("restricts payslips to their owner and payroll staff, without revealing existence", async () => {
    const emp = await as(USERS.employee);
    const peer = await as(USERS.linePeer);
    const mgr = await as(USERS.manager);
    const sa = await as(USERS.superAdmin);
    const mine = await myPayslips(emp);
    expect(mine.length).toBeGreaterThan(0);
    const itemId = mine[0].payrollItem.id;
    expect((await getPayslipDetail(emp, itemId)).employeeId).toBe(emp.employeeId);
    for (const other of [peer, mgr, sa]) await expect(getPayslipDetail(other, itemId)).rejects.toThrow(/not found/i);
    const hr = await as(USERS.hrAdmin);
    expect((await getPayslipDetail(hr, itemId)).id).toBe(itemId);
    expect(await db.auditLog.count({ where: { action: "PAYSLIP_VIEWED", entityId: itemId } })).toBeGreaterThan(0);
  });

  it("denies service calls outside a role's permissions", async () => {
    const mgr = await as(USERS.manager);
    const period = await db.payrollPeriod.findFirstOrThrow({ where: { status: "OPEN" } });
    await expect(createRun(mgr, period.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listAuditLogs(mgr, { page: 1, pageSize: 10 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveUser(await as(USERS.hrAdmin), { email: "x@ttraders.example", name: "X", roleIds: [], isActive: true, employeeId: null } as never)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("limits report catalogue by role and scopes manager reports to the team", async () => {
    const mgr = await as(USERS.manager);
    const keys = visibleReports(mgr).map((r) => r.key);
    expect(keys).not.toContain("payroll-register");
    expect(keys).toContain("attendance");
    await expect(runReport(mgr, "payroll-register", parseFilters({}))).rejects.toBeInstanceOf(ForbiddenError);
    const r = await runReport(mgr, "employees", parseFilters({}));
    const teamNos = (await db.employee.findMany({ where: { id: { in: await managedEmployeeIds(mgr.employeeId!) } }, select: { employeeNo: true } })).map((e) => e.employeeNo);
    expect(r.rows.length).toBeGreaterThan(0);
    for (const row of r.rows) expect(teamNos).toContain(row.no);
  });
});
