import { db } from "@/lib/db";
import { addDaysISO, isoWeekday, type ISODate, fromDbDate } from "@/lib/time";
import { loadAuthContext, type AuthContext } from "@/server/auth/context";

export const DOMAIN = "ttraders.example";
export const PASSWORD = "PeopleHub@2026";

/** Demo accounts and personas used across tests (see prisma/seed/workforce.ts). */
export const USERS = {
  superAdmin: `admin@${DOMAIN}`, // Hafiz — IT Manager, SUPER_ADMIN
  hrAdmin: `hr.admin@${DOMAIN}`, // Nurul — HR Manager, HR_ADMIN (payroll approver)
  hrExec: `hr.exec@${DOMAIN}`, // Mei Ling — HR Executive, HR_EXECUTIVE (payroll preparer)
  manager: `manager@${DOMAIN}`, // Daniel — Production Manager, head of Production (65 staff)
  employee: `employee@${DOMAIN}`, // Siti — Machine Operator, Line 1 day shift
  linePeer: `izzati.roslan@${DOMAIN}`, // Machine Operator, Line 1 — same line leader as Siti
  engineer: `kai.wong@${DOMAIN}`, // IT System Administrator, office hours, reports to Hafiz
  opsManager: `kavitha.muniandy@${DOMAIN}`, // Operations Manager
  opsStaff: `hui.ng@${DOMAIN}`, // Inventory Executive, Warehouse
  accountant: `kah.lee@${DOMAIN}`, // Accountant, Finance
} as const;

export async function as(email: string): Promise<AuthContext> {
  const u = await db.user.findUniqueOrThrow({ where: { email } });
  return loadAuthContext(u.id, { ip: "10.9.8.7", userAgent: "vitest" });
}

export async function employeeIdOf(email: string) {
  const u = await db.user.findUniqueOrThrow({ where: { email }, select: { employeeId: true } });
  return u.employeeId!;
}

/** The first working weekday (Mon–Fri, not a public holiday) on or after `from`, plus `skip` more. */
export async function workingDay(from: ISODate, skip = 0): Promise<ISODate> {
  const holidays = new Set((await db.holiday.findMany()).map((h) => fromDbDate(h.date)));
  let d = from;
  let left = skip;
  for (;;) {
    if (isoWeekday(d) <= 5 && !holidays.has(d)) {
      if (left === 0) return d;
      left--;
    }
    d = addDaysISO(d, 1);
  }
}

export async function leaveTypeId(code: string) {
  return (await db.leaveType.findUniqueOrThrow({ where: { code } })).id;
}
