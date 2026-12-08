import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Tells next.config.ts that this `next build` is for Workers (OpenNext passes its
// environment to the build it runs), so the Workers Prisma client is bundled.
process.env.HURIS_BUILD_TARGET = "workers";

// No incremental (ISR) cache: every page is rendered per request with per-user data
// (see next.config.ts), so there is nothing to cache between requests.
export default defineCloudflareConfig({});
