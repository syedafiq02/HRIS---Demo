import { db, type DbOrTx } from "@/lib/db";
import { ForbiddenError } from "@/lib/errors";
import type { Prisma } from "@/generated/prisma/client";
import { can, type AuthContext } from "./context";
import type { Permission } from "./permissions";

/**
 * Management scope of an employee: direct reports plus everyone in departments they head.
 * The employee themself is excluded — managers cannot approve their own requests.
 */
export async function managedEmployeeIds(employeeId: string, client: DbOrTx = db): Promise<string[]> {
  const direct = await client.employee.findMany({ where: { managerId: employeeId, deletedAt: null }, select: { id: true } });
  const headed = await client.department.findMany({ where: { headId: employeeId }, select: { id: true } });
  const ids = new Set(direct.map((e) => e.id));
  if (headed.length) {
    const inDepts = await client.employee.findMany({
      where: { departmentId: { in: headed.map((d) => d.id) }, deletedAt: null },
      select: { id: true },
    });
    for (const e of inDepts) ids.add(e.id);
  }
  ids.delete(employeeId);
  return [...ids];
}

export type EmployeeScope = { kind: "all" } | { kind: "ids"; ids: string[] };

/**
 * Resolve which employees the caller may see for a given capability.
 * `includeSelf` adds the caller's own employee record (self-service views).
 */
export async function resolveScope(
  ctx: AuthContext,
  perms: { all?: Permission; team?: Permission },
  opts: { includeSelf?: boolean; client?: DbOrTx } = {},
): Promise<EmployeeScope> {
  if (perms.all && can(ctx, perms.all)) return { kind: "all" };
  const ids: string[] = [];
  if (perms.team && can(ctx, perms.team) && ctx.employeeId) {
    ids.push(...(await managedEmployeeIds(ctx.employeeId, opts.client)));
  }
  if (opts.includeSelf && ctx.employeeId) ids.push(ctx.employeeId);
  return { kind: "ids", ids };
}

export function scopeWhere(scope: EmployeeScope, field = "employeeId"): Record<string, unknown> {
  if (scope.kind === "all") return {};
  return { [field]: { in: scope.ids } };
}

export function employeeScopeWhere(scope: EmployeeScope): Prisma.EmployeeWhereInput {
  return scope.kind === "all" ? {} : { id: { in: scope.ids } };
}

export function inScope(scope: EmployeeScope, employeeId: string): boolean {
  return scope.kind === "all" || scope.ids.includes(employeeId);
}

export async function assertInScope(
  ctx: AuthContext,
  employeeId: string,
  perms: { all?: Permission; team?: Permission },
  opts: { includeSelf?: boolean; client?: DbOrTx } = {},
): Promise<EmployeeScope> {
  const scope = await resolveScope(ctx, perms, opts);
  if (!inScope(scope, employeeId)) throw new ForbiddenError("This record is outside your authorised scope.");
  return scope;
}
