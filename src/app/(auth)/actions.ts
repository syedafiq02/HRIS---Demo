"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { login, requestPasswordReset, resetPassword } from "@/server/auth/authenticate";
import { clearSessionCookie, readSessionToken, requestMeta, setSessionCookie } from "@/server/auth/current";
import { revokeSessionByToken } from "@/server/auth/sessions";
import { securityEvent } from "@/server/audit";
import { DomainError } from "@/lib/errors";

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(200),
  password: z.string().min(1, "Enter your password").max(200),
  next: z.string().optional(),
});

/** Only allow same-site relative redirects after login (prevents open redirects). */
function safeNext(next?: string) {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/dashboard";
  return next;
}

export async function loginAction(raw: z.input<typeof loginSchema>): Promise<ActionResult<{ redirectTo: string }>> {
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const res = await login(parsed.data.email, parsed.data.password, await requestMeta());
  if (!res.ok) return { ok: false, error: res.error };
  await setSessionCookie(res.token, res.expiresAt);
  return { ok: true, data: { redirectTo: res.mustChangePassword ? "/account?tab=security&required=1" : safeNext(parsed.data.next) } };
}

export async function logoutAction() {
  const token = await readSessionToken();
  if (token) {
    await revokeSessionByToken(token);
    await securityEvent("LOGOUT", "Signed out", await requestMeta());
  }
  await clearSessionCookie();
  redirect("/login");
}

const forgotSchema = z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email address").max(200) });

/**
 * Always responds the same way whether or not the account exists. Reset links are
 * delivered by the configured email channel; with no channel configured (development),
 * the link is returned for on-screen display only when NODE_ENV !== "production".
 */
export async function forgotPasswordAction(raw: z.input<typeof forgotSchema>): Promise<ActionResult<{ devLink: string | null }>> {
  const parsed = forgotSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { token } = await requestPasswordReset(parsed.data.email, await requestMeta());
  const devLink = token && process.env.NODE_ENV !== "production" ? `/reset-password#token=${token}` : null;
  // No email channel is integrated yet: in production, users are directed to an administrator,
  // who can issue a one-time password from Administration → Users. (Same reply for every email.)
  const message =
    process.env.NODE_ENV === "production"
      ? "Your request was recorded. Self-service email reset is not enabled for this organisation; please contact your system administrator for a temporary password."
      : "If the account exists, a reset link has been created (shown below in development).";
  return { ok: true, data: { devLink }, message };
}

const resetSchema = z
  .object({ token: z.string().min(20).max(200), password: z.string().min(10).max(200), confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords do not match" });

export async function resetPasswordAction(raw: z.input<typeof resetSchema>): Promise<ActionResult> {
  const parsed = resetSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  try {
    await resetPassword(parsed.data.token, parsed.data.password, await requestMeta());
    return { ok: true, data: undefined, message: "Your password has been reset. Please sign in." };
  } catch (e) {
    return { ok: false, error: e instanceof DomainError ? e.message : "Unable to reset password." };
  }
}
