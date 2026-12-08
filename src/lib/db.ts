import { PrismaLibSql } from "@prisma/adapter-libsql";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/** True inside a Cloudflare Worker (the OpenNext build), false under Node.js. */
export const onWorkers = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";

/**
 * SQLite via libSQL. DATABASE_URL is either a local file (`file:./prisma/dev.db`)
 * or a Turso database (`libsql://<db>-<org>.turso.io`, with DATABASE_AUTH_TOKEN).
 * On Workers only Turso works (no file system), over the libSQL web client.
 */
function createClient() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const adapter = new PrismaLibSql({ url, authToken: process.env.DATABASE_AUTH_TOKEN || undefined });
  return new PrismaClient({ adapter });
}

// Workers forbid reusing a connection across requests, so there each request
// gets its own client, keyed by the request's ExecutionContext.
const perRequest = new WeakMap<object, PrismaClient>();

function getClient(): PrismaClient {
  if (onWorkers) {
    const { ctx } = getCloudflareContext();
    let client = perRequest.get(ctx);
    if (!client) {
      client = createClient();
      perRequest.set(ctx, client);
    }
    return client;
  }
  if (!globalForPrisma.prisma) globalForPrisma.prisma = createClient();
  return globalForPrisma.prisma;
}

/**
 * Shared Prisma client (one per process under Node.js, reused across hot reloads in
 * development; one per request on Workers). Created lazily on first use, so importing
 * this module (e.g. while `next build` collects route config) doesn't require DATABASE_URL.
 */
export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = getClient();
    const value = Reflect.get(client, prop, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

export type Db = PrismaClient;
/** Transaction client type, accepted by services so they can join an outer transaction. */
export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
export type DbOrTx = PrismaClient | Tx;
