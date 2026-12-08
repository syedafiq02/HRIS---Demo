import "server-only";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { DomainError } from "@/lib/errors";
import { canAny } from "./auth/context";
import { getCurrentAuth, type CurrentAuth } from "./auth/current";
import type { Permission } from "./auth/permissions";

import type { ActionResult } from "@/lib/action-result";
export type { ActionResult };

type Options = {
  /** Caller must hold at least one of these. Services still enforce scope themselves. */
  permission?: Permission | Permission[];
  /** Paths to revalidate after success (defaults to the whole app layout). */
  revalidate?: string[];
  /** Success message shown as a toast. */
  message?: string;
};

/**
 * Standard server-action pipeline:
 *  1. resolve the session on the server (never trust the client about identity),
 *  2. check coarse permission, 3. validate input with Zod,
 *  4. run the service, 5. map errors to safe messages (no stack traces or SQL to the client).
 */
export async function runAction<S extends z.ZodType, R>(
  schema: S,
  raw: unknown,
  handler: (input: z.infer<S>, ctx: CurrentAuth) => Promise<R>,
  opts: Options = {},
): Promise<ActionResult<R>> {
  try {
    const ctx = await getCurrentAuth();
    if (!ctx) return { ok: false, error: "Your session has expired. Please sign in again." };
    const perms = opts.permission ? (Array.isArray(opts.permission) ? opts.permission : [opts.permission]) : [];
    if (perms.length && !canAny(ctx, ...perms)) return { ok: false, error: "You do not have permission to perform this action." };

    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join(".") || "_";
        (fieldErrors[key] ??= []).push(issue.message);
      }
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input.", fieldErrors };
    }

    const data = await handler(parsed.data, ctx);
    for (const p of opts.revalidate ?? ["/"]) revalidatePath(p, "layout");
    return { ok: true, data, message: opts.message };
  } catch (err) {
    unstable_rethrow(err);
    return { ok: false, error: toSafeMessage(err) };
  }
}

export function toSafeMessage(err: unknown): string {
  if (err instanceof DomainError) return err.message;
  if (err instanceof z.ZodError) return err.issues[0]?.message ?? "Invalid input.";
  const e = err as { code?: string; meta?: { target?: unknown; driverAdapterError?: { cause?: { originalCode?: string; constraint?: { index?: string } } } }; message?: string };
  if (e?.code === "P2002") return "A record with the same unique value already exists.";
  if (e?.code === "P2003") return "This change refers to a record that does not exist or is still in use.";
  if (e?.code === "P2025") return "The record was not found or has already been changed.";
  // Business-rule triggers abort with the constraint's name (prisma/migrations/*_business_constraints).
  const msg = e?.message ?? "";
  if (msg.includes("leave_no_overlap_excl")) return "This leave overlaps with another pending or approved leave application.";
  if (/\b\w+_chk\b/.test(msg)) return "The data violates a business rule. Please review the values.";
  // Another request held SQLite's write lock for too long.
  if (/SQLITE_BUSY|database is locked/i.test(msg)) return "The system is busy. Please try again in a moment.";
  // Unexpected: log server-side with detail, return a generic message.
  console.error("[action] unexpected error", err);
  return "Something went wrong while processing your request. Please try again.";
}
