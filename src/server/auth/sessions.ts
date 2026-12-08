import { db } from "@/lib/db";
import { randomToken, sha256 } from "@/lib/crypto";

/** Session lifetimes (overridable via env). */
export function sessionLimits() {
  return {
    maxAgeMs: Number(process.env.SESSION_MAX_AGE_HOURS ?? 12) * 3_600_000,
    idleMs: Number(process.env.SESSION_IDLE_MINUTES ?? 120) * 60_000,
  };
}

const TOUCH_INTERVAL_MS = 5 * 60_000;

/**
 * Server-side sessions: the cookie carries a random 256-bit token; only its SHA-256 hash is
 * stored, so a database leak does not expose usable session tokens. Sessions can be revoked.
 */
export async function createSession(userId: string, meta: { ip?: string | null; userAgent?: string | null } = {}) {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + sessionLimits().maxAgeMs);
  await db.session.create({
    data: {
      userId,
      tokenHash: sha256(token),
      expiresAt,
      ipAddress: meta.ip ?? null,
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
    },
  });
  return { token, expiresAt };
}

export type ValidSession = { sessionId: string; userId: string; expiresAt: Date };

export async function validateSession(token: string | undefined | null, now = new Date()): Promise<ValidSession | null> {
  if (!token || token.length < 20 || token.length > 100) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: sha256(token) },
    select: { id: true, userId: true, expiresAt: true, lastSeenAt: true, revokedAt: true, user: { select: { isActive: true, deletedAt: true, lockedUntil: true } } },
  });
  if (!session || session.revokedAt) return null;
  if (session.expiresAt <= now) return null;
  if (now.getTime() - session.lastSeenAt.getTime() > sessionLimits().idleMs) return null;
  if (!session.user.isActive || session.user.deletedAt) return null;
  if (now.getTime() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await db.session.update({ where: { id: session.id }, data: { lastSeenAt: now } }).catch(() => undefined);
  }
  return { sessionId: session.id, userId: session.userId, expiresAt: session.expiresAt };
}

export async function revokeSessionByToken(token: string): Promise<void> {
  await db.session.updateMany({ where: { tokenHash: sha256(token), revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function revokeAllSessions(userId: string, exceptSessionId?: string): Promise<number> {
  const r = await db.session.updateMany({
    where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
    data: { revokedAt: new Date() },
  });
  return r.count;
}

export async function purgeExpiredSessions(): Promise<number> {
  const r = await db.session.deleteMany({ where: { OR: [{ expiresAt: { lt: new Date() } }, { revokedAt: { lt: new Date(Date.now() - 30 * 86_400_000) } }] } });
  return r.count;
}
