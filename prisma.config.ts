import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // Fallback so `prisma generate` (postinstall) works on build hosts
    // without DATABASE_URL; runtime still requires a real value.
    url: process.env.DATABASE_URL ?? "",
  },
});
