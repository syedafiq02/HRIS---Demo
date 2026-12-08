/**
 * PRODUCTION BOOTSTRAP — idempotent.
 *
 * Creates reference data (permissions, system roles, settings, statutory rule versions,
 * salary components, shifts, leave types, public holidays) and ONE Super Admin account.
 * It never creates demo people or demo accounts.
 *
 * Required environment:
 *   BOOTSTRAP_ADMIN_EMAIL     e.g. it.admin@your-company.com.my
 *   BOOTSTRAP_ADMIN_PASSWORD  a strong one-time password (min 12 chars); the admin must change it after first login
 *   BOOTSTRAP_ADMIN_NAME      optional, defaults to "System Administrator"
 *
 * Usage:  npm run db:deploy && npm run db:bootstrap
 */
import "dotenv/config";
import { db } from "../src/lib/db";
import { hashPassword, passwordPolicy } from "../src/server/auth/password";
import { seedHolidays, seedReference } from "./seed/reference";

async function main() {
  console.log("› Reference data…");
  await seedReference();
  await seedHolidays();

  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!email || !password) {
    console.log("ℹ BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_PASSWORD not set — skipping administrator creation.");
    return;
  }
  const policy = passwordPolicy.safeParse(password);
  if (!policy.success || password.length < 12) throw new Error("BOOTSTRAP_ADMIN_PASSWORD must be at least 12 characters with upper-case, lower-case and a digit.");

  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`ℹ User ${email} already exists — not modified.`);
    return;
  }
  const role = await db.role.findUniqueOrThrow({ where: { key: "SUPER_ADMIN" } });
  const user = await db.user.create({
    data: {
      email,
      name: process.env.BOOTSTRAP_ADMIN_NAME?.trim() || "System Administrator",
      passwordHash: await hashPassword(password),
      mustChangePassword: true,
      isDemo: false,
      roles: { create: { roleId: role.id } },
    },
  });
  await db.auditLog.create({ data: { category: "SECURITY", action: "BOOTSTRAP_ADMIN_CREATED", entityType: "User", entityId: user.id, summary: `Initial super administrator ${email} created by bootstrap` } });
  console.log(`✔ Super administrator ${email} created. Sign in and change the password immediately.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
    // Exit explicitly (see prisma/seed.ts): avoids a native libSQL crash on Windows at shutdown.
    process.exit(process.exitCode ?? 0);
  });
