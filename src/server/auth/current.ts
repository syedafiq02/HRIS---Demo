import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { can, canAny, loadAuthContext, type AuthContext } from "./context";
import type { Permission } from "./permissions";
import { validateSession } from "./sessions";
import { onWorkers } from "@/lib/db";

export const SESSION_COOKIE = "ph_session";

function secureCookies(): boolean {
  if (process.env.COOKIE_SECURE !== undefined) return process.env.COOKIE_SECURE === "true";
  return process.env.NODE_ENV === "production";
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: secureCookies(),
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function readSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

export async function requestMeta() {
  const h = await headers();
  // On Cloudflare Workers the edge sets CF-Connecting-IP itself (a client can't forge it,
  // whereas Cloudflare appends to a client-sent X-Forwarded-For).
  if (onWorkers) return { ip: h.get("cf-connecting-ip") ?? "direct", userAgent: h.get("user-agent")?.slice(0, 300) ?? null };
  // Forwarding headers are client-controlled unless a trusted reverse proxy overwrites them.
  // Only honour them when TRUST_PROXY=true (set this only behind your own proxy/load balancer).
  const trust = process.env.TRUST_PROXY === "true";
  const fwd = trust ? h.get("x-forwarded-for") : null;
  const ip = trust ? (fwd ? fwd.split(",")[0].trim() : h.get("x-real-ip")) : null;
  return { ip: ip ?? "direct", userAgent: h.get("user-agent")?.slice(0, 300) ?? null };
}

export type CurrentAuth = AuthContext & { sessionId: string };

/** Resolve the signed-in user for this request (memoised per request). */
export const getCurrentAuth = cache(async (): Promise<CurrentAuth | null> => {
  const token = await readSessionToken();
  const session = await validateSession(token);
  if (!session) return null;
  try {
    const ctx = await loadAuthContext(session.userId, await requestMeta());
    return { ...ctx, sessionId: session.sessionId };
  } catch {
    return null;
  }
});

/** For pages/layouts: redirect to login when there is no valid session. */
export async function requireAuth(): Promise<CurrentAuth> {
  const ctx = await getCurrentAuth();
  if (!ctx) redirect("/login");
  return ctx;
}

/** For pages: require at least one of the given permissions, else render 403. */
export async function requirePagePermission(...anyOf: Permission[]): Promise<CurrentAuth> {
  const ctx = await requireAuth();
  if (!canAny(ctx, ...anyOf)) forbidden();
  return ctx;
}

export { can, canAny };
