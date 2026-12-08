import "dotenv/config";
import { defineConfig } from "prisma/config";

// Prisma Migrate (`prisma migrate dev`) works on local SQLite files only.
// `npm run db:deploy` (scripts/migrate.ts) applies migrations to both local
// files and Turso (libsql://) databases.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: process.env.DATABASE_URL ?? "file:./prisma/dev.db",
  },
});
