import { z } from "zod";
import { optionalIsoDate, optionalUuid } from "@/lib/validation/common";
import { db } from "@/lib/db";
import { randomToken } from "@/lib/crypto";
import { DomainError, ForbiddenError, NotFoundError } from "@/lib/errors";
import type { AuditCategory, Prisma } from "@/generated/prisma/client";
import { audit } from "../audit";
import { assertCan, type AuthContext } from "../auth/context";
import { hashPassword } from "../auth/password";
import { ALL_PERMISSIONS } from "../auth/permissions";
import { revokeAllSessions } from "../auth/sessions";

export const userSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email().max(120),
  employeeId: optionalUuid,
  roleIds: z.array(z.string().uuid()).min(1, "Assign at least one role"),
  isActive: z.boolean(),
});

export const roleSchema = z.object({
  id: z.string().uuid().optional(),
  key: z.string().trim().toUpperCase().min(3).max(30).regex(/^[A-Z_]+$/, "Use capital letters and underscores"),
  name: z.string().trim().min(3).max(60),
  description: z.string().trim().max(300).optional().nullable(),
  permissions: z.array(z.string()).refine((ps) => ps.every((p) => (ALL_PERMISSIONS as string[]).includes(p)), "Unknown permission"),
});

async function superAdminCount(excludeUserId?: string) {
  return db.user.count({
    where: { isActive: true, deletedAt: null, ...(excludeUserId ? { id: { not: excludeUserId } } : {}), roles: { some: { role: { permissions: { some: { permission: { key: "role.manage" } } } } } } },
  });
}

export async function listUsers(ctx: AuthContext, f: { q?: string; roleId?: string; status?: string; page: number; pageSize: number }) {
  assertCan(ctx, "user.manage");
  const where: Prisma.UserWhereInput = {
    deletedAt: null,
    ...(f.status === "active" ? { isActive: true } : f.status === "inactive" ? { isActive: false } : f.status === "locked" ? { lockedUntil: { gt: new Date() } } : {}),
    ...(f.roleId ? { roles: { some: { roleId: f.roleId } } } : {}),
    ...(f.q ? { OR: [{ name: { contains: f.q, mode: "insensitive" } }, { email: { contains: f.q, mode: "insensitive" } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    db.user.findMany({
      where,
      orderBy: { name: "asc" },
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
      select: { id: true, name: true, email: true, isActive: true, isDemo: true, lastLoginAt: true, lockedUntil: true, mustChangePassword: true, employee: { select: { id: true, employeeNo: true } }, roles: { select: { role: { select: { id: true, name: true, key: true } } } } },
    }),
    db.user.count({ where }),
  ]);
  return { rows, total };
}

export async function saveUser(ctx: AuthContext, input: z.infer<typeof userSchema>) {
  assertCan(ctx, "user.manage");
  return db.$transaction(async (tx) => {
    const roles = await tx.role.findMany({ where: { id: { in: input.roleIds } }, include: { permissions: { include: { permission: true } } } });
    if (roles.length !== input.roleIds.length) throw new DomainError("Unknown role selected.");
    const grantsAdmin = roles.some((r) => r.permissions.some((p) => p.permission.key === "role.manage"));
    if (grantsAdmin && !ctx.permissions.has("role.manage")) throw new ForbiddenError("Only role administrators can grant administrative roles.");
    if (input.employeeId) {
      const linked = await tx.user.findFirst({ where: { employeeId: input.employeeId, ...(input.id ? { id: { not: input.id } } : {}) } });
      if (linked) throw new DomainError("That employee already has a user account.");
    }
    let tempPassword: string | null = null;
    let user;
    if (input.id) {
      if (input.id === ctx.userId && !input.isActive) throw new DomainError("You cannot deactivate your own account.");
      const current = await tx.user.findUniqueOrThrow({ where: { id: input.id }, include: { roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } } } });
      const wasAdmin = current.roles.some((r) => r.role.permissions.some((p) => p.permission.key === "role.manage"));
      if (wasAdmin && (!grantsAdmin || !input.isActive) && (await superAdminCount(input.id)) === 0) throw new DomainError("At least one active administrator must remain.");
      user = await tx.user.update({ where: { id: input.id }, data: { name: input.name, email: input.email, employeeId: input.employeeId, isActive: input.isActive } });
      await tx.userRole.deleteMany({ where: { userId: input.id } });
    } else {
      tempPassword = `Ph-${randomToken(9)}7k`;
      user = await tx.user.create({ data: { name: input.name, email: input.email, employeeId: input.employeeId, isActive: input.isActive, passwordHash: await hashPassword(tempPassword), mustChangePassword: true } });
    }
    await tx.userRole.createMany({ data: input.roleIds.map((roleId) => ({ userId: user.id, roleId })) });
    await audit(tx, ctx, { category: "SECURITY", action: input.id ? "USER_UPDATED" : "USER_CREATED", entityType: "User", entityId: user.id, summary: `${input.id ? "Updated" : "Created"} user ${input.email} with role(s) ${roles.map((r) => r.name).join(", ")}${input.isActive ? "" : " (inactive)"}` });
    return { id: user.id, tempPassword, deactivated: !input.isActive };
  }).then(async (r) => {
    if (r.deactivated) await revokeAllSessions(r.id);
    return r;
  });
}

export async function adminResetPassword(ctx: AuthContext, userId: string) {
  assertCan(ctx, "user.manage");
  if (userId === ctx.userId) throw new DomainError("Use Account Settings to change your own password.");
  const temp = `Ph-${randomToken(9)}3m`;
  await db.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(temp), mustChangePassword: true, failedLoginCount: 0, lockedUntil: null } });
  await revokeAllSessions(userId);
  await audit(db, ctx, { category: "SECURITY", action: "PASSWORD_RESET_BY_ADMIN", entityType: "User", entityId: userId, summary: "Administrator issued a temporary password; sessions revoked" });
  return temp;
}

export async function unlockUser(ctx: AuthContext, userId: string) {
  assertCan(ctx, "user.manage");
  await db.user.update({ where: { id: userId }, data: { failedLoginCount: 0, lockedUntil: null } });
  await audit(db, ctx, { category: "SECURITY", action: "USER_UNLOCKED", entityType: "User", entityId: userId, summary: "Account unlocked" });
}

export async function revokeUserSessions(ctx: AuthContext, userId: string) {
  assertCan(ctx, "user.manage");
  const n = await revokeAllSessions(userId);
  await audit(db, ctx, { category: "SECURITY", action: "SESSIONS_REVOKED", entityType: "User", entityId: userId, summary: `${n} session(s) revoked` });
  return n;
}

export async function listRoles(ctx: AuthContext) {
  if (!ctx.permissions.has("role.manage")) assertCan(ctx, "user.manage");
  return db.role.findMany({ orderBy: { name: "asc" }, include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } } });
}

export async function saveRole(ctx: AuthContext, input: z.infer<typeof roleSchema>) {
  assertCan(ctx, "role.manage");
  return db.$transaction(async (tx) => {
    let role;
    if (input.id) {
      const current = await tx.role.findUniqueOrThrow({ where: { id: input.id }, include: { permissions: { include: { permission: true } } } });
      const hadAdmin = current.permissions.some((p) => p.permission.key === "role.manage");
      if (hadAdmin && !input.permissions.includes("role.manage")) {
        const others = await tx.user.count({ where: { isActive: true, roles: { some: { role: { id: { not: input.id }, permissions: { some: { permission: { key: "role.manage" } } } } } } } });
        if (others === 0) throw new DomainError("Removing role management here would leave no administrator.");
      }
      role = await tx.role.update({ where: { id: input.id }, data: { name: input.name, description: input.description ?? null, ...(current.isSystem ? {} : { key: input.key }) } });
      await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
    } else {
      role = await tx.role.create({ data: { key: input.key, name: input.name, description: input.description ?? null } });
    }
    const perms = await tx.permission.findMany({ where: { key: { in: input.permissions } } });
    await tx.rolePermission.createMany({ data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })) });
    await audit(tx, ctx, { category: "SECURITY", action: input.id ? "ROLE_UPDATED" : "ROLE_CREATED", entityType: "Role", entityId: role.id, summary: `${input.id ? "Updated" : "Created"} role ${role.name} (${perms.length} permissions)`, changes: { permissions: input.permissions }, raw: true });
    return role;
  });
}

export async function deleteRole(ctx: AuthContext, id: string) {
  assertCan(ctx, "role.manage");
  const role = await db.role.findUnique({ where: { id }, include: { _count: { select: { users: true } } } });
  if (!role) throw new NotFoundError("Role");
  if (role.isSystem) throw new DomainError("System roles cannot be deleted.");
  if (role._count.users) throw new DomainError("Remove all users from this role first.");
  await db.role.delete({ where: { id } });
  await audit(db, ctx, { category: "SECURITY", action: "ROLE_DELETED", entityType: "Role", entityId: id, summary: `Deleted role ${role.name}` });
}

export async function listAuditLogs(ctx: AuthContext, f: { category?: string; q?: string; entityType?: string; actorId?: string; from?: string; to?: string; page: number; pageSize: number }) {
  assertCan(ctx, "audit.view");
  const where: Prisma.AuditLogWhereInput = {
    ...(f.category ? { category: f.category as AuditCategory } : {}),
    ...(f.entityType ? { entityType: f.entityType } : {}),
    ...(f.actorId ? { actorUserId: f.actorId } : {}),
    ...(f.from || f.to ? { createdAt: { ...(f.from ? { gte: new Date(`${f.from}T00:00:00+08:00`) } : {}), ...(f.to ? { lte: new Date(`${f.to}T23:59:59+08:00`) } : {}) } } : {}),
    ...(f.q ? { OR: [{ summary: { contains: f.q, mode: "insensitive" } }, { action: { contains: f.q, mode: "insensitive" } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    db.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (f.page - 1) * f.pageSize, take: f.pageSize, include: { actor: { select: { name: true, email: true } } } }),
    db.auditLog.count({ where }),
  ]);
  return { rows, total };
}

// ─────────────────────────── Notifications ───────────────────────────

export async function listNotifications(userId: string, opts: { unreadOnly?: boolean; take?: number } = {}) {
  return db.notification.findMany({ where: { userId, ...(opts.unreadOnly ? { readAt: null } : {}) }, orderBy: { createdAt: "desc" }, take: opts.take ?? 50 });
}

export async function unreadCount(userId: string) {
  return db.notification.count({ where: { userId, readAt: null } });
}

export async function markNotificationRead(userId: string, id: string) {
  await db.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: new Date() } });
}

export async function markAllNotificationsRead(userId: string) {
  await db.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
}

// ─────────────────────────── Announcements ───────────────────────────

export const announcementSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(3).max(150),
  body: z.string().trim().min(5).max(5000),
  departmentId: optionalUuid,
  isPinned: z.boolean(),
  expiresAt: optionalIsoDate,
});

export async function listAnnouncements(ctx: AuthContext, take = 20) {
  const emp = ctx.employeeId ? await db.employee.findUnique({ where: { id: ctx.employeeId }, select: { departmentId: true } }) : null;
  const manage = ctx.permissions.has("announcement.manage");
  return db.announcement.findMany({
    where: {
      deletedAt: null,
      ...(manage ? {} : { publishedAt: { lte: new Date() }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }),
      ...(manage ? {} : { AND: [{ OR: [{ departmentId: null }, ...(emp?.departmentId ? [{ departmentId: emp.departmentId }] : [])] }] }),
    },
    orderBy: [{ isPinned: "desc" }, { publishedAt: "desc" }],
    take,
    include: { department: { select: { name: true } } },
  });
}

export async function saveAnnouncement(ctx: AuthContext, input: z.infer<typeof announcementSchema>) {
  assertCan(ctx, "announcement.manage");
  const data = { title: input.title, body: input.body, departmentId: input.departmentId, isPinned: input.isPinned, expiresAt: input.expiresAt ? new Date(`${input.expiresAt}T23:59:59+08:00`) : null };
  return db.$transaction(async (tx) => {
    const a = input.id ? await tx.announcement.update({ where: { id: input.id }, data }) : await tx.announcement.create({ data: { ...data, createdById: ctx.userId } });
    if (!input.id) {
      const users = await tx.user.findMany({
        where: { isActive: true, deletedAt: null, id: { not: ctx.userId }, ...(input.departmentId ? { employee: { departmentId: input.departmentId } } : {}) },
        select: { id: true },
      });
      const { notify } = await import("../notify");
      await notify(tx, users.map((u) => u.id), { type: "ANNOUNCEMENT", title: "New announcement", body: input.title, link: "/announcements" });
    }
    await audit(tx, ctx, { category: "DATA", action: input.id ? "ANNOUNCEMENT_UPDATED" : "ANNOUNCEMENT_PUBLISHED", entityType: "Announcement", entityId: a.id, summary: input.title });
    return a;
  });
}

export async function deleteAnnouncement(ctx: AuthContext, id: string) {
  assertCan(ctx, "announcement.manage");
  await db.announcement.update({ where: { id }, data: { deletedAt: new Date() } });
  await audit(db, ctx, { category: "DATA", action: "ANNOUNCEMENT_REMOVED", entityType: "Announcement", entityId: id, summary: "Removed announcement" });
}
