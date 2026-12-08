import "dotenv/config";

// Runs in each test worker before any test module is imported, so the Prisma client binds to the test DB.
process.env.DATABASE_URL = process.env.DATABASE_URL_TEST;
process.env.ENABLE_DEMO_ACCOUNTS = "true";
