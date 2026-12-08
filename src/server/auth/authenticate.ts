import { db } from "@/lib/db";
import { randomToken, sha256 } from "@/lib/crypto";
import { DomainError } from "@/lib/errors";
import { audit, securityEvent } from "../audit";
import type { AuthContext } from "./context";
import { burnPasswordCheck, hashPassword, passwordPolicy, verifyPassword } from "./password";
import { consumeRateLimit, resetRateLimit } from "./rate-limit";
import { createSession, revokeAllSessions } from "./sessions";

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const GENERIC = "Invalid email or password.";

export type LoginMeta = { ip?: string | null; userAgent?: string | null };

export type LoginResult =
  | { ok: true; token: string; expiresAt: Date; userId: string; mustChangePassword: boolean }
  | { ok: false; error: string };

function demoAllowed() {
  return process.env.NODE_ENV !== "production" && process.env.ENABLE_DEMO_ACCOUNTS === "true";
}

export async function login(emailRaw: string, password: string, meta: LoginMeta = {}): Promise<LoginResult> {
  const email = emailRaw.trim().toLowerCase();
  const knownIp = meta.ip && meta.ip !== "direct" ? meta.ip : null;
  const emailKey = `login:email:${email}`;
  // Per-IP limiting needs a trustworthy client IP (TRUST_PROXY); per-email limiting and lockout always apply.
  const ipLimit = knownIp ? await consumeRateLimit(`login:ip:${knownIp}`, 30, 900) : { allowed: true };
  const emailLimit = await consumeRateLimit(emailKey, 10, 900);
  if (!ipLimit.allowed || !emailLimit.allowed) {
    await securityEvent("LOGIN_RATE_LIMITED", `Login rate limit hit for ${email}`, meta);
    return { ok: false, error: "Too many sign-in attempts. Please wait a few minutes and try again." };
  }

  const user = await db.user.findUnique({ where: { email } });
  if (!user || user.deletedAt) {
    await burnPasswordCheck(password);
    await securityEvent("LOGIN_FAILED", `Failed sign-in for unknown account`, { ...meta, changes: { email } });
    return { ok: false, error: GENERIC };
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await burnPasswordCheck(password);
    await securityEvent("LOGIN_LOCKED", `Sign-in attempt on locked account`, { ...meta, userId: user.id });
    return { ok: false, error: "This account is temporarily locked after repeated failed attempts. Try again later or contact your administrator." };
  }
  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    const failed = user.failedLoginCount + 1;
    const lock = failed >= MAX_FAILED;
    await db.user.update({
      where: { id: user.id },
      data: { failedLoginCount: lock ? 0 : failed, lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null },
    });
    await securityEvent(lock ? "ACCOUNT_LOCKED" : "LOGIN_FAILED", lock ? `Account locked after ${MAX_FAILED} failed attempts` : "Failed sign-in (wrong password)", { ...meta, userId: user.id });
    return { ok: false, error: GENERIC };
  }
  if (!user.isActive) {
    await securityEvent("LOGIN_BLOCKED", "Sign-in attempt on deactivated account", { ...meta, userId: user.id });
    return { ok: false, error: GENERIC };
  }
  if (user.isDemo && !demoAllowed()) {
    await securityEvent("LOGIN_BLOCKED", "Demo account sign-in blocked (demo accounts disabled)", { ...meta, userId: user.id });
    return { ok: false, error: "Demo accounts are disabled in this environment." };
  }

  await db.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } });
  await resetRateLimit(emailKey);
  const session = await createSession(user.id, meta);
  await securityEvent("LOGIN_SUCCESS", "Signed in", { ...meta, userId: user.id });
  return { ok: true, token: session.token, expiresAt: session.expiresAt, userId: user.id, mustChangePassword: user.mustChangePassword };
}

export async function changePassword(ctx: AuthContext, current: string, next: string, currentSessionId?: string) {
  const parsed = passwordPolicy.safeParse(next);
  if (!parsed.success) throw new DomainError(parsed.error.issues[0].message);
  const user = await db.user.findUniqueOrThrow({ where: { id: ctx.userId } });
  if (!(await verifyPassword(current, user.passwordHash))) throw new DomainError("Your current password is incorrect.");
  if (await verifyPassword(next, user.passwordHash)) throw new DomainError("The new password must differ from the current one.");
  await db.user.update({
    where: { id: ctx.userId },
    data: { passwordHash: await hashPassword(next), mustChangePassword: false, passwordChangedAt: new Date() },
  });
  await revokeAllSessions(ctx.userId, currentSessionId);
  await audit(db, ctx, { category: "SECURITY", action: "PASSWORD_CHANGED", entityType: "User", entityId: ctx.userId, summary: "Changed own password; other sessions revoked" });
}

const RESET_TTL_MS = 30 * 60_000;

/**
 * Issue a password-reset token. Always behaves the same whether or not the email exists.
 * Returns the raw token only so the caller can hand it to a delivery channel (email) —
 * it is never stored in clear text.
 */
export async function requestPasswordReset(emailRaw: string, meta: LoginMeta = {}): Promise<{ token: string | null }> {
  const email = emailRaw.trim().toLowerCase();
  const limit = await consumeRateLimit(`reset:${meta.ip && meta.ip !== "direct" ? meta.ip : `email:${email}`}`, 5, 900);
  if (!limit.allowed) return { token: null };
  const user = await db.user.findUnique({ where: { email } });
  if (!user || !user.isActive || user.deletedAt) {
    await securityEvent("PASSWORD_RESET_REQUESTED", "Password reset requested for unknown/inactive account", { ...meta, changes: { email } });
    return { token: null };
  }
  const token = randomToken(32);
  await db.passwordResetToken.create({ data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) } });
  await securityEvent("PASSWORD_RESET_REQUESTED", "Password reset requested", { ...meta, userId: user.id });
  return { token };
}

export async function resetPassword(token: string, newPassword: string, meta: LoginMeta = {}): Promise<void> {
  const parsed = passwordPolicy.safeParse(newPassword);
  if (!parsed.success) throw new DomainError(parsed.error.issues[0].message);
  const rec = await db.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!rec || rec.usedAt || rec.expiresAt < new Date()) throw new DomainError("This reset link is invalid or has expired.");
  await db.$transaction([
    db.user.update({
      where: { id: rec.userId },
      data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false, failedLoginCount: 0, lockedUntil: null, passwordChangedAt: new Date() },
    }),
    db.passwordResetToken.update({ where: { id: rec.id }, data: { usedAt: new Date() } }),
    db.passwordResetToken.updateMany({ where: { userId: rec.userId, usedAt: null }, data: { usedAt: new Date() } }),
  ]);
  await revokeAllSessions(rec.userId);
  await securityEvent("PASSWORD_RESET", "Password reset via reset link; all sessions revoked", { ...meta, userId: rec.userId });
}
