import { db } from "@/lib/db";

/**
 * Fixed-window rate limiter backed by the database so it holds across multiple app instances.
 * Returns whether the call is allowed and when the window resets.
 */
export async function consumeRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; remaining: number; resetAt: Date }> {
  // Upsert-then-read in one transaction. SQLite serialises writers, so concurrent
  // calls for the same key can't both read a stale count.
  const row = await db.$transaction(async (tx) => {
    const now = new Date();
    const freshResetAt = new Date(now.getTime() + windowSeconds * 1000);
    const bucket = await tx.rateLimitBucket.upsert({
      where: { key },
      create: { key, count: 1, resetAt: freshResetAt },
      update: { count: { increment: 1 } },
    });
    if (bucket.resetAt <= now) {
      // The window has expired: start a new one.
      return tx.rateLimitBucket.update({ where: { key }, data: { count: 1, resetAt: freshResetAt } });
    }
    return bucket;
  });
  return { allowed: row.count <= limit, remaining: Math.max(0, limit - row.count), resetAt: row.resetAt };
}

export async function resetRateLimit(key: string): Promise<void> {
  await db.rateLimitBucket.deleteMany({ where: { key } });
}
