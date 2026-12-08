import { db, type DbOrTx } from "@/lib/db";
import type { AuditCategory, Prisma } from "@/generated/prisma/client";
import type { AuthContext } from "./auth/context";

/** Keys whose values must never be written to the audit log in clear text. */
const SENSITIVE_KEYS = /(password|token|ic|passport|account|bank|tax|salary|basic|amount|pay|epf|socso|eis|pcb|zakat|secret)/i;

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEYS.test(k) ? "[REDACTED]" : redact(v, depth + 1);
    }
    return out;
  }
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "object" && value && "toString" in value) return String(value);
  return value;
}

export type AuditEntry = {
  category?: AuditCategory;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  changes?: unknown;
  /** Set true to keep values exactly as given (caller guarantees nothing sensitive). */
  raw?: boolean;
};

export async function audit(client: DbOrTx, actor: AuthContext | null, entry: AuditEntry): Promise<void> {
  await client.auditLog.create({
    data: {
      category: entry.category ?? "DATA",
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      summary: entry.summary.slice(0, 500),
      changes:
        entry.changes === undefined
          ? undefined
          : ((entry.raw ? entry.changes : redact(entry.changes)) as Prisma.InputJsonValue),
      actorUserId: actor?.userId ?? null,
      ipAddress: actor?.ip ?? null,
      userAgent: actor?.userAgent?.slice(0, 300) ?? null,
    },
  });
}

/** Security events with no authenticated actor (failed logins etc.). */
export async function securityEvent(
  action: string,
  summary: string,
  meta: { userId?: string | null; ip?: string | null; userAgent?: string | null; changes?: unknown } = {},
): Promise<void> {
  await db.auditLog.create({
    data: {
      category: "SECURITY",
      action,
      entityType: "User",
      entityId: meta.userId ?? null,
      summary,
      changes: meta.changes === undefined ? undefined : (redact(meta.changes) as Prisma.InputJsonValue),
      actorUserId: meta.userId ?? null,
      ipAddress: meta.ip ?? null,
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
    },
  });
}

/** Shallow diff of two plain objects, returning only changed keys. */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = normalize(before[k]);
    const b = normalize(after[k]);
    if (JSON.stringify(a) !== JSON.stringify(b)) out[k] = { from: a, to: b };
  }
  return out;
}

function normalize(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString();
  if (v && typeof v === "object" && "toFixed" in v) return String(v);
  return v ?? null;
}
