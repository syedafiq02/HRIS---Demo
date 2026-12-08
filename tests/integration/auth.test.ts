import { afterEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { sha256 } from "@/lib/crypto";
import { changePassword, login, requestPasswordReset, resetPassword } from "@/server/auth/authenticate";
import { revokeSessionByToken, validateSession } from "@/server/auth/sessions";
import { as, PASSWORD, USERS } from "./helpers";

const ip = (n: number) => ({ ip: `192.0.2.${n}`, userAgent: "vitest" });

async function unlock(email: string) {
  await db.user.update({ where: { email }, data: { failedLoginCount: 0, lockedUntil: null } });
  await db.rateLimitBucket.deleteMany({ where: { key: { contains: email } } });
}

describe("authentication", () => {
  afterEach(() => {
    process.env.ENABLE_DEMO_ACCOUNTS = "true";
  });

  it("signs in with valid credentials and stores only a hash of the session token", async () => {
    const res = await login(USERS.employee, PASSWORD, ip(1));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    const stored = await db.session.findFirst({ where: { userId: res.userId }, orderBy: { createdAt: "desc" } });
    expect(stored?.tokenHash).toBe(sha256(res.token));
    expect(JSON.stringify(stored)).not.toContain(res.token);
    const session = await validateSession(res.token);
    expect(session?.userId).toBe(res.userId);
  });

  it("is case-insensitive on email and returns a generic error for wrong password or unknown user", async () => {
    const ok = await login(USERS.employee.toUpperCase(), PASSWORD, ip(2));
    expect(ok.ok).toBe(true);
    const wrong = await login(USERS.employee, "Wrong-password-1", ip(2));
    const unknown = await login("nobody@ttraders.example", "Wrong-password-1", ip(2));
    expect(wrong).toEqual({ ok: false, error: "Invalid email or password." });
    expect(unknown).toEqual({ ok: false, error: "Invalid email or password." });
    await unlock(USERS.employee);
  });

  it("locks the account after 5 consecutive failures, even with the right password afterwards", async () => {
    const email = USERS.linePeer;
    for (let i = 0; i < 5; i++) await login(email, `Nope-${i}-Password`, ip(3));
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    expect(user.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
    const res = await login(email, PASSWORD, ip(3));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/locked/i);
    const events = await db.auditLog.count({ where: { action: "ACCOUNT_LOCKED", actorUserId: user.id } });
    expect(events).toBeGreaterThan(0);
    await unlock(email);
    expect((await login(email, PASSWORD, ip(3))).ok).toBe(true);
  });

  it("rate-limits repeated attempts per email", async () => {
    const email = USERS.opsStaff;
    let limited = false;
    for (let i = 0; i < 12; i++) {
      const r = await login(email, `Bad-${i}-Password`, ip(10 + i));
      if (!r.ok && /too many/i.test(r.error)) limited = true;
      // keep the account from locking so we observe the rate limiter specifically
      await db.user.update({ where: { email }, data: { failedLoginCount: 0, lockedUntil: null } });
    }
    expect(limited).toBe(true);
    await unlock(email);
  });

  it("blocks demo accounts when demo mode is disabled", async () => {
    process.env.ENABLE_DEMO_ACCOUNTS = "false";
    const res = await login(USERS.manager, PASSWORD, ip(30));
    expect(res).toEqual({ ok: false, error: "Demo accounts are disabled in this environment." });
  });

  it("rejects deactivated users", async () => {
    const leaver = await db.user.findFirstOrThrow({ where: { isActive: false } });
    const res = await login(leaver.email, PASSWORD, ip(31));
    expect(res.ok).toBe(false);
  });

  it("revokes sessions on logout and expires idle sessions", async () => {
    const res = await login(USERS.engineer, PASSWORD, ip(32));
    if (!res.ok) throw new Error(res.error);
    await revokeSessionByToken(res.token);
    expect(await validateSession(res.token)).toBeNull();

    const res2 = await login(USERS.engineer, PASSWORD, ip(32));
    if (!res2.ok) throw new Error(res2.error);
    const threeHoursLater = new Date(Date.now() + 3 * 3600_000);
    expect(await validateSession(res2.token, threeHoursLater)).toBeNull();
  });

  it("password reset tokens are single-use and revoke existing sessions", async () => {
    const email = USERS.accountant;
    const before = await login(email, PASSWORD, ip(33));
    if (!before.ok) throw new Error(before.error);
    const { token } = await requestPasswordReset(email, ip(33));
    expect(token).toBeTruthy();
    // Unknown emails get the same (empty) response — no account enumeration.
    expect(await requestPasswordReset("ghost@ttraders.example", ip(34))).toEqual({ token: null });

    await expect(resetPassword(token!, "short")).rejects.toThrow();
    await resetPassword(token!, "Brand-New-Pass-2027");
    await expect(resetPassword(token!, "Another-Pass-2027")).rejects.toThrow(/invalid or has expired/);
    expect(await validateSession(before.token)).toBeNull();
    expect((await login(email, "Brand-New-Pass-2027", ip(33))).ok).toBe(true);
    // restore
    const ctx = await as(email);
    await changePassword(ctx, "Brand-New-Pass-2027", PASSWORD);
  });

  it("changePassword requires the current password", async () => {
    const ctx = await as(USERS.accountant);
    await expect(changePassword(ctx, "not-my-password", "Whatever-Pass-1")).rejects.toThrow();
  });
});
