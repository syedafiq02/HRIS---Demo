# Deployment Guide — TTR PeopleHub

## 1. Topology

```
Internet ──HTTPS──▶ Reverse proxy / load balancer (TLS, X-Forwarded-For)
                     └──▶ PeopleHub app container (Node.js, port 3000)
                            ├──▶ SQLite database: a file on a persistent volume, or Turso (libSQL)
                            └──▶ Persistent volume: FILE_STORAGE_DIR (encrypted uploads)
```

PeopleHub is stateless apart from the database and the upload volume. Sessions live in the database.

- **Single server:** a SQLite file (`DATABASE_URL=file:/app/data/peoplehub.db`) on a persistent volume. Run exactly one app instance against a given file.
- **Several replicas or serverless hosts:** a [Turso](https://turso.tech) database (`DATABASE_URL=libsql://…` plus `DATABASE_AUTH_TOKEN`), shared by every instance, plus shared upload storage.

SQLite allows one writer at a time. Write transactions take the lock up front and are short, so this is ample for an HRIS of this size; under contention a request waits briefly and may be asked to retry.

## 2. Environment variables

Copy [`.env.example`](../.env.example) to `.env`. Every variable is documented there.

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | Yes | `file:/path/to/db.sqlite` or `libsql://<db>-<org>.turso.io`. |
| `DATABASE_AUTH_TOKEN` | Turso only | `turso db tokens create <db>`. Keep it secret. |
| `DATA_ENCRYPTION_KEY` | Yes | 32 random bytes, base64. **Back it up.** Losing it makes encrypted data unrecoverable. |
| `DATA_HASH_KEY` | Yes | At least 32 random bytes, base64. |
| `SESSION_SECRET` | Yes | At least 32 characters. |
| `APP_URL` | Yes | Public HTTPS URL. |
| `FILE_STORAGE_DIR` | Yes | Persistent, backed-up path (`/app/storage/uploads` in the image). |
| `NODE_ENV` | Yes | `production` (set by the image). |
| `ENABLE_DEMO_ACCOUNTS` | — | Must be `false` in production (demo sign-in is refused anyway). |
| `TRUST_PROXY` | — | `true` only behind your own proxy that overwrites `X-Forwarded-For`. |
| `SESSION_MAX_AGE_HOURS`, `SESSION_IDLE_MINUTES` | — | Defaults 12 and 120. |
| `COOKIE_SECURE` | — | Defaults to on in production. |
| `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`, `BOOTSTRAP_ADMIN_NAME` | First run | Remove after bootstrap. |
| `DOCKER_DATABASE_URL` | Compose only | Overrides the default `file:/app/data/peoplehub.db`, e.g. with a Turso URL. |

Generate secrets:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"     # DATA_ENCRYPTION_KEY
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"     # DATA_HASH_KEY
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"  # SESSION_SECRET
```

The app validates its environment at start-up and fails with a clear message if anything is missing or malformed.

## 3. Option A: Docker Compose (single server)

> These Docker files were written for this release but not built in the development environment, because Docker was unavailable there. The standalone server they package was built and smoke-tested directly. Run the steps below in a staging environment first.

```bash
cp .env.example .env            # fill in secrets, APP_URL, BOOTSTRAP_ADMIN_*
docker compose build
docker compose run --rm migrate # migrations + bootstrap (reference data + first Super Admin)
docker compose up -d app        # http://<host>:3000 (put TLS in front)
```

- `Dockerfile` stages: `deps` (npm ci + Prisma client), `builder` (next build), `tools` (migrations and scripts), `runner` (standalone server, non-root user `nextjs`, health check on `/api/health`).
- Volumes: `data` (the SQLite database file) and `uploads` (encrypted files). Back up both.

**Upgrades:**

```bash
git pull
docker compose build
docker compose run --rm migrate      # applies new migrations; bootstrap is idempotent
docker compose up -d app
```

## 4. Option B: Node.js directly

```bash
npm ci
npm run db:deploy                    # migrations
npm run db:bootstrap                 # reference data + first Super Admin (idempotent)
npm run build
# copy static assets next to the standalone server
cp -r .next/static .next/standalone/.next/static && cp -r public .next/standalone/public
NODE_ENV=production PORT=3000 node .next/standalone/server.js
```

Run it under a process manager (systemd or PM2) behind Nginx or a load balancer that terminates TLS.

## 4a. Option C: Cloudflare Workers (OpenNext + Turso + R2)

The app runs as a Cloudflare Worker through the [OpenNext adapter](https://opennext.js.org/cloudflare). There is no disk on Workers, so the database must be **Turso** and uploads go to an **R2 bucket**. Configuration is in [`wrangler.jsonc`](../wrangler.jsonc) and [`open-next.config.ts`](../open-next.config.ts).

**Plan requirement:** use the **Workers Paid** plan. Signing in hashes the password with bcrypt (about 350 ms of CPU), well over the free plan's 10 ms per request, and the bundle is larger than the free plan's 3 MB limit.

**One-time set-up**

```bash
# 1. Database (Turso): create it, then apply migrations and create the first admin from your machine.
turso db create ttr-peoplehub
turso db show ttr-peoplehub --url                 # libsql://…  → DATABASE_URL
turso db tokens create ttr-peoplehub              # → DATABASE_AUTH_TOKEN
DATABASE_URL=libsql://… DATABASE_AUTH_TOKEN=… npm run db:deploy
DATABASE_URL=libsql://… DATABASE_AUTH_TOKEN=… DATA_ENCRYPTION_KEY=… DATA_HASH_KEY=…   BOOTSTRAP_ADMIN_EMAIL=… BOOTSTRAP_ADMIN_PASSWORD=… npm run db:bootstrap

# 2. Upload storage (R2).
npx wrangler r2 bucket create ttr-peoplehub-files

# 3. Secrets (never in wrangler.jsonc). Use the same encryption and hash keys as step 1.
npx wrangler secret put DATABASE_URL
npx wrangler secret put DATABASE_AUTH_TOKEN
npx wrangler secret put DATA_ENCRYPTION_KEY
npx wrangler secret put DATA_HASH_KEY
npx wrangler secret put SESSION_SECRET
```

Set `APP_URL` in `wrangler.jsonc` → `vars` to the Worker's public URL (or custom domain).

**Deploying**

- From your machine: `npm run deploy` (builds with OpenNext, then uploads with Wrangler).
- From Git (Workers Builds): in the Cloudflare dashboard, create a **Worker** (not a Pages project) connected to the repository, named `ttr-peoplehub` to match `wrangler.jsonc`, with build command `npx opennextjs-cloudflare build` and deploy command `npx opennextjs-cloudflare deploy`. The build needs no database or secrets.
- Run `npm run db:deploy` against Turso **before** deploying a release that adds migrations.

**How it differs from the Node.js deployments**

| Concern | On Workers |
|---|---|
| Prisma client | The build bundles a second generated client (`generator workers`, `runtime = "cloudflare"`), because Workers can't compile WebAssembly at runtime. |
| Database connections | One Prisma client per request (Workers forbid reusing connections across requests). |
| Uploads | Encrypted blobs in the R2 bucket bound as `FILES`; `FILE_STORAGE_DIR` is ignored. |
| Client IP | Taken from `CF-Connecting-IP` (set by Cloudflare); `TRUST_PROXY` is not used. |
| Request proxy (`src/proxy.ts`) | Runs as Node.js middleware, which OpenNext marks experimental on Cloudflare. It only redirects requests without a session cookie; every page still authenticates on the server. |
| Local Workers build | `npm run cf:build` creates symlinks; on Windows it needs Developer Mode or WSL. |

## 5. First-time set-up after deployment

1. Sign in as the bootstrap Super Admin and change the password (forced).
2. **Administration → Settings → Company:** legal name, SSM number, address, and EPF, PERKESO and LHDN employer numbers.
3. **Organisation:** departments, heads and positions.
4. **Settings → Shifts & holidays:** confirm shifts and schedules. Check the year's public holidays against the official gazette, including state holidays for your location.
5. **Settings → Leave types:** confirm entitlements against company policy (Employment Act minimums apply).
6. **Users:** create HR administrators. Assign the HR role to at least two people so payroll maker-checker can work.
7. HR: **Payroll → Statutory rules.** Verify each version against official publications and mark it verified.
8. HR: salary components, employees with salary structures, and **YTD opening balances** if going live mid-year.
9. Run a **parallel payroll** against your current system for at least one month before going live.

## 6. Operations

| Task | How |
|---|---|
| Health check | `GET /api/health` returns `{"status":"ok"}` (200) or 503. No internals are revealed. |
| Logs | stdout and stderr. Request bodies and action arguments are not logged. |
| Backups | SQLite file: a daily consistent copy (`sqlite3 peoplehub.db ".backup backup.db"`, not a plain file copy while the app runs). Turso: point-in-time restore is built in (check your plan's retention); export with `turso db shell <db> .dump` for an off-site copy. Plus a snapshot of the upload volume. Keep encryption keys in a separate secure store. Test restores quarterly. |
| Restore | Restore the database and upload volume to the same point in time, using the same `DATA_ENCRYPTION_KEY` and `DATA_HASH_KEY`. |
| Scaling | With Turso, add app replicas behind the load balancer; shared storage is needed for uploads (a network volume). A SQLite file supports one app instance. |
| Migrations | `npm run db:deploy` (works for both a file and Turso; Prisma Migrate itself cannot connect to Turso). Never `migrate reset` or `db push` against production. |
| Time zone | Business logic uses Asia/Kuala_Lumpur explicitly. The server time zone does not matter. |
| Monitoring | Watch 5xx rates, the health endpoint, database connections, and `SECURITY` audit events (lockouts, failed logins). |

## 7. Production checklist

- [ ] `NODE_ENV=production`, `ENABLE_DEMO_ACCOUNTS=false`, demo seed **never** run.
- [ ] Unique, strong secrets held in a secret manager; encryption keys backed up separately.
- [ ] HTTPS only; HSTS active; `TRUST_PROXY` set correctly.
- [ ] Database not reachable from the internet; TLS to a managed database.
- [ ] Backups configured and a restore tested.
- [ ] `BOOTSTRAP_ADMIN_PASSWORD` removed after first run.
- [ ] Statutory rule versions verified.
- [ ] Holidays for the year confirmed.
- [ ] At least two HR approvers for payroll.
- [ ] PDPA notice issued to employees (see [SECURITY_AND_PRIVACY.md](SECURITY_AND_PRIVACY.md#pdpa)).
