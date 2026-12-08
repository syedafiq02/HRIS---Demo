import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import "dotenv/config";

/**
 * Prepares the dedicated test database once per run: applies migrations and loads the
 * deterministic demo dataset (which itself exercises the services end-to-end).
 * Never points at the development database.
 */
export default function setup() {
  const url = process.env.DATABASE_URL_TEST;
  if (!url) throw new Error("DATABASE_URL_TEST must be set for integration tests (see .env.example).");
  if (url === process.env.DATABASE_URL) throw new Error("DATABASE_URL_TEST must differ from DATABASE_URL — tests replace all data.");
  // A local test database starts from an empty file each run.
  if (url.startsWith("file:")) {
    const file = url.slice("file:".length);
    for (const suffix of ["", "-wal", "-shm", "-journal"]) rmSync(file + suffix, { force: true });
  }
  const env = { ...process.env, DATABASE_URL: url, NODE_ENV: "test" as const, ENABLE_DEMO_ACCOUNTS: "true" };
  execSync("npx tsx scripts/migrate.ts", { env, stdio: "inherit" });
  execSync("npx tsx prisma/seed.ts", { env, stdio: "inherit" });
}
