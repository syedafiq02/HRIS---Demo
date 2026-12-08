import { db, type DbOrTx } from "@/lib/db";
import { ForbiddenError, UnauthenticatedError } from "@/lib/errors";
import type { Permission } from "./permissions";

/** Everything a service needs to know about the caller. Built server-side only. */
export type AuthContext = {
  userId: string;
  name: string;
  email: string;
  employeeId: string | null;
  roles: string[];
  permissions: ReadonlySet<string>;
  ip?: string | null;
  userAgent?: string | null;
};

export function can(ctx: AuthContext, permission: Permission): boolean {
  return ctx.permissions.has(permission);
}

export function canAny(ctx: AuthContext, ...permissions: Permission[]): boolean {
  return permissions.some((p) => ctx.permissions.has(p));
}

export function assertCan(ctx: AuthContext, ...anyOf: Permission[]): void {
  if (!canAny(ctx, ...anyOf)) throw new ForbiddenError();
}

export function assertEmployeeLinked(ctx: AuthContext): string {
  if (!ctx.employeeId) throw new ForbiddenError("Your account is not linked to an employee record.");
  return ctx.employeeId;
}

/** Load roles + effective permissions for a user from the database. */
export async function loadAuthContext(
  userId: string,
  meta: { ip?: string | null; userAgent?: string | null } = {},
  client: DbOrTx = db,
): Promise<AuthContext> {
  const user = await client.user.findFirst({
    where: { id: userId, isActive: true, deletedAt: null },
    select: {
      id: true,
      name: true,
      email: true,
      employeeId: true,
      roles: { select: { role: { select: { key: true, permissions: { select: { permission: { select: { key: true } } } } } } } },
    },
  });
  if (!user) throw new UnauthenticatedError();
  const permissions = new Set<string>();
  for (const ur of user.roles) for (const rp of ur.role.permissions) permissions.add(rp.permission.key);
  return {
    userId: user.id,
    name: user.name,
    email: user.email,
    employeeId: user.employeeId,
    roles: user.roles.map((r) => r.role.key),
    permissions,
    ip: meta.ip ?? null,
    userAgent: meta.userAgent ?? null,
  };
}
