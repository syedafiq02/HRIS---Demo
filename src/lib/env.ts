import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DATA_ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, "base64").length === 32, "DATA_ENCRYPTION_KEY must be 32 bytes, base64-encoded"),
  DATA_HASH_KEY: z
    .string()
    .refine((v) => Buffer.from(v, "base64").length >= 32, "DATA_HASH_KEY must be at least 32 bytes, base64-encoded"),
  SESSION_SECRET: z.string().min(32),
  APP_URL: z.string().url().default("http://localhost:3000"),
  FILE_STORAGE_DIR: z.string().default("./storage/uploads"),
  ENABLE_DEMO_ACCOUNTS: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  SESSION_MAX_AGE_HOURS: z.coerce.number().int().positive().default(12),
  SESSION_IDLE_MINUTES: z.coerce.number().int().positive().default(120),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => (v === undefined ? undefined : v === "true")),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

/** Validated server environment. Throws a descriptive error on misconfiguration. */
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration — ${issues}`);
  }
  cached = parsed.data;
  return cached;
}

/** Demo accounts may only sign in outside production, or when explicitly enabled. */
export function demoAccountsEnabled(): boolean {
  const e = env();
  return e.NODE_ENV !== "production" && e.ENABLE_DEMO_ACCOUNTS === true;
}
