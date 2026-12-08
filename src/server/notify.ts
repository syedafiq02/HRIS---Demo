import { db, type DbOrTx } from "@/lib/db";
import type { Permission } from "./auth/permissions";

export type NotificationType =
  | "LEAVE_SUBMITTED"
  | "LEAVE_APPROVED"
  | "LEAVE_REJECTED"
  | "LEAVE_CANCELLED"
  | "ATTENDANCE_CORRECTION_REQUESTED"
  | "ATTENDANCE_CORRECTION_APPROVED"
  | "ATTENDANCE_CORRECTION_REJECTED"
  | "OVERTIME_SUBMITTED"
  | "OVERTIME_DECIDED"
  | "PAYROLL_SUBMITTED"
  | "PAYROLL_COMPLETED"
  | "PAYSLIP_PUBLISHED"
  | "ANNOUNCEMENT"
  | "TRAINING_ASSIGNED"
  | "PERFORMANCE_REVIEW"
  | "INTERVIEW_SCHEDULED"
  | "SEPARATION"
  | "GENERAL";

export type NotificationInput = {
  type: NotificationType;
  title: string;
  body: string;
  link?: string;
};

/**
 * Delivery channels. In-app delivery is always on (rows in `notifications`). External channels
 * (e.g. email) plug in here; none is enabled until configured, so nothing leaves the system.
 */
export interface ExternalChannel {
  name: string;
  enabled(): boolean;
  deliver(to: { userId: string; email: string }, n: NotificationInput): Promise<void>;
}

const externalChannels: ExternalChannel[] = [];

export function registerChannel(channel: ExternalChannel) {
  externalChannels.push(channel);
}

/** Create in-app notifications (inside the caller's transaction when given). */
export async function notify(client: DbOrTx, userIds: (string | null | undefined)[], n: NotificationInput): Promise<void> {
  const ids = [...new Set(userIds.filter((x): x is string => !!x))];
  if (!ids.length) return;
  await client.notification.createMany({
    data: ids.map((userId) => ({ userId, type: n.type, title: n.title, body: n.body, link: n.link ?? null })),
  });
  // External channels are best-effort and run after the request, outside the transaction.
  const active = externalChannels.filter((c) => c.enabled());
  if (active.length) {
    queueMicrotask(async () => {
      try {
        const users = await db.user.findMany({ where: { id: { in: ids }, isActive: true }, select: { id: true, email: true } });
        for (const c of active) for (const u of users) await c.deliver({ userId: u.id, email: u.email }, n).catch(() => undefined);
      } catch {
        /* never break the main flow on notification delivery */
      }
    });
  }
}

export async function userIdOfEmployee(client: DbOrTx, employeeId: string | null | undefined): Promise<string | null> {
  if (!employeeId) return null;
  const u = await client.user.findFirst({ where: { employeeId, isActive: true, deletedAt: null }, select: { id: true } });
  return u?.id ?? null;
}

export async function userIdsWithPermission(client: DbOrTx, permission: Permission, excludeUserId?: string): Promise<string[]> {
  const users = await client.user.findMany({
    where: {
      isActive: true,
      deletedAt: null,
      roles: { some: { role: { permissions: { some: { permission: { key: permission } } } } } },
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
    },
    select: { id: true },
  });
  return users.map((u) => u.id);
}
