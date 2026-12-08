import type { NextConfig } from "next";

/**
 * TTR PeopleHub — Next.js configuration.
 *
 * Cache Components is deliberately disabled: almost every page in an HRIS is
 * per-user and contains confidential data, so pages render dynamically per
 * request and no session-derived data is cached on the server.
 */
/**
 * Set by open-next.config.ts when building for Cloudflare Workers. That build uses the
 * Workers variant of the generated Prisma client (prisma/schema.prisma, generator "workers").
 */
const forWorkers = process.env.HURIS_BUILD_TARGET === "workers";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      // Next.js hydration requires inline scripts unless nonces are used.
      "script-src 'self' 'unsafe-inline'" + (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""),
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self'" + (process.env.NODE_ENV === "development" ? " ws:" : ""),
      "frame-ancestors 'none'",
      "form-action 'self'",
      "base-uri 'self'",
      "object-src 'none'",
    ].join("; "),
  },
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]
    : []),
];

const nextConfig: NextConfig = {
  cacheComponents: false,
  output: "standalone",
  poweredByHeader: false,
  // Dev logs would otherwise print server-action arguments (passwords, IC numbers).
  logging: { serverFunctions: false },
  serverExternalPackages: ["exceljs", "pdf-lib", "bcryptjs", "@libsql/client", "libsql"],
  experimental: {
    authInterrupts: true,
    serverActions: {
      bodySizeLimit: "12mb",
    },
  },
  turbopack: {
    resolveAlias: forWorkers ? { "@/generated/prisma/client": "./src/generated/prisma-workers/client.ts" } : {},
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
