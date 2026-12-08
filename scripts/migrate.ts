/**
 * Applies pending Prisma migrations (prisma/migrations/<name>/migration.sql) to the
 * database in DATABASE_URL — a local SQLite file or a Turso (libsql://) database.
 *
 * Prisma Migrate cannot connect to Turso, so this script does the `migrate deploy`
 * part itself. It records migrations in Prisma's own `_prisma_migrations` table
 * (same checksum format), so it stays compatible with `prisma migrate dev` locally.
 *
 *   npm run db:deploy
 */
import "dotenv/config";
import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";

const MIGRATIONS_DIR = path.join(process.cwd(), "prisma", "migrations");

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const client = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN || undefined });

  await client.execute(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id"                    TEXT PRIMARY KEY NOT NULL,
    "checksum"              TEXT NOT NULL,
    "finished_at"           DATETIME,
    "migration_name"        TEXT NOT NULL,
    "logs"                  TEXT,
    "rolled_back_at"        DATETIME,
    "started_at"            DATETIME NOT NULL DEFAULT current_timestamp,
    "applied_steps_count"   INTEGER UNSIGNED NOT NULL DEFAULT 0
  )`);

  const applied = new Map<string, { checksum: string; finished: boolean }>();
  const rows = await client.execute(`SELECT migration_name, checksum, finished_at FROM _prisma_migrations WHERE rolled_back_at IS NULL`);
  for (const r of rows.rows) applied.set(String(r.migration_name), { checksum: String(r.checksum), finished: r.finished_at !== null });

  const names = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(path.join(MIGRATIONS_DIR, d.name, "migration.sql")))
    .map((d) => d.name)
    .sort();

  let count = 0;
  for (const name of names) {
    const sql = readFileSync(path.join(MIGRATIONS_DIR, name, "migration.sql"), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    const prev = applied.get(name);
    if (prev) {
      if (!prev.finished) throw new Error(`Migration ${name} previously failed. Fix the database manually, then mark it rolled back.`);
      if (prev.checksum !== checksum) console.warn(`warning: ${name} was modified after it was applied`);
      continue;
    }

    const id = randomUUID();
    const startedAt = Date.now();
    // The whole migration and its bookkeeping row commit together, or not at all.
    await client.executeMultiple(`BEGIN;\n${sql}\n;\nINSERT INTO "_prisma_migrations" (id, checksum, migration_name, started_at, finished_at, applied_steps_count) VALUES ('${id}', '${checksum}', '${name}', ${startedAt}, ${Date.now()}, 1);\nCOMMIT;`).catch(async (err) => {
      await client.execute("ROLLBACK").catch(() => {});
      throw new Error(`Migration ${name} failed: ${(err as Error).message}`);
    });
    console.log(`applied ${name}`);
    count++;
  }

  console.log(count ? `${count} migration(s) applied.` : "Database is up to date.");
  client.close();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
