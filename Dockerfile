# syntax=docker/dockerfile:1.7
# TTR PeopleHub — production image (Next.js standalone output).
#
#   docker build -t ttr-peoplehub .
#
# Stages:
#   deps    — install all dependencies (generates the Prisma client via postinstall)
#   builder — build the Next.js app
#   tools   — full toolchain for one-off jobs: migrations, bootstrap, demo seed
#   runner  — minimal runtime, non-root, no dev dependencies or source

ARG NODE_VERSION=24-bookworm-slim

FROM node:${NODE_VERSION} AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# prisma generate makes no database connection, so no DATABASE_URL is needed here.
RUN npm ci

FROM deps AS builder
WORKDIR /app
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx prisma generate && npm run build

FROM deps AS tools
WORKDIR /app
COPY . .
RUN npx prisma generate
ENV NODE_ENV=production
# Default job: apply migrations, then idempotent reference data + first admin.
# The job runs as root; it hands the SQLite data folder to the runtime user (uid 1001) afterwards.
CMD ["sh", "-c", "npx tsx scripts/migrate.ts && npx tsx prisma/bootstrap.ts; s=$?; [ -d /app/data ] && chown -R 1001:1001 /app/data; exit $s"]

FROM node:${NODE_VERSION} AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    FILE_STORAGE_DIR=/app/storage/uploads \
    DATABASE_URL=file:/app/data/peoplehub.db
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates curl && rm -rf /var/lib/apt/lists/* \
 && groupadd --system --gid 1001 nodejs && useradd --system --uid 1001 --gid nodejs nextjs \
 && mkdir -p /app/storage/uploads /app/data && chown -R nextjs:nodejs /app/storage /app/data
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
USER nextjs
EXPOSE 3000
# SQLite database (when DATABASE_URL is a local file) and encrypted uploads.
VOLUME ["/app/data", "/app/storage/uploads"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD curl -fsS http://localhost:3000/api/health || exit 1
CMD ["node", "server.js"]
