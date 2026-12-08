# Deployment Guide — TTR PeopleHub

## 1. Topology

```
Internet ──HTTPS──▶ Reverse proxy / load balancer (TLS, X-Forwarded-For)
                     └──▶ PeopleHub app container (Node.js, port 3000)
                            ├──▶ PostgreSQL 15+ (private network)
                            └──▶ Persistent volume: FILE_STORAGE_DIR (encrypted uploads)
```

PeopleHub is stateless apart from PostgreSQL and the upload volume. Sessions live in the database, so you can run several app replicas if they share the database and the upload storage.

## 2. Environment variables

Copy [`.env.example`](../.env.example) to `.env`. Every variable is documented there.

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | Yes | Add `sslmode=require` for managed databases. |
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
| `POSTGRES_PASSWORD` | Compose only | Password for the bundled database container. |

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
cp .env.example .env            # fill in secrets, APP_URL, POSTGRES_PASSWORD, BOOTSTRAP_ADMIN_*
docker compose build
docker compose up -d db
docker compose run --rm migrate # prisma migrate deploy + bootstrap (reference data + first Super Admin)
docker compose up -d app        # http://<host>:3000 (put TLS in front)
```

- `Dockerfile` stages: `deps` (npm ci + Prisma client), `builder` (next build), `tools` (migrations and scripts), `runner` (standalone server, non-root user `nextjs`, health check on `/api/health`).
- Volumes: `pgdata` (database) and `uploads` (encrypted files). Back up both.
- The database port is not published by default.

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
| Backups | Daily PostgreSQL dump (`pg_dump -Fc`) plus a snapshot of the upload volume. Keep encryption keys in a separate secure store. Test restores quarterly. |
| Restore | Restore the database and upload volume to the same point in time, using the same `DATA_ENCRYPTION_KEY` and `DATA_HASH_KEY`. |
| Scaling | Add app replicas behind the load balancer. Shared storage is needed for uploads (a network volume). |
| Migrations | `prisma migrate deploy` only. Never `migrate reset` or `db push` against production. |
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
