# TTR PeopleHub

**Empowering People. Simplifying Work.**

TTR PeopleHub is the human resource information system (HRIS) for **TTraders Resources**, a single company operating in Malaysia. It covers the employee lifecycle end to end: records, attendance, leave, Malaysian payroll, recruitment, performance, training, reporting, notifications and a full audit trail, with separate experiences for Super Admins, HR Admins, HR Executives, Managers and Employees.

> **Statutory notice.** PeopleHub *calculates* EPF, SOCSO, EIS and PCB/MTD from versioned rule tables and *prepares data* for KWSP, PERKESO and LHDN submissions. It does **not** file anything with any government agency. The shipped statutory parameters are marked *unverified*; an authorised payroll officer must verify them against official publications before live payroll. See [docs/PAYROLL_CALCULATION.md](docs/PAYROLL_CALCULATION.md).

## Contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Quick start (local development)](#quick-start-local-development)
- [Demo accounts](#demo-accounts)
- [Scripts](#scripts)
- [Testing](#testing)
- [Production deployment](#production-deployment)
- [Documentation](#documentation)
- [Known limitations](#known-limitations)

## Features

| Module | Highlights |
|---|---|
| **Employees** | Directory with search and filters; profiles with employment history, contracts, documents, bank accounts and emergency contacts; encrypted IC, passport, tax and bank numbers with audited reveal; onboarding and offboarding checklists; separations. |
| **Organisation** | Departments (with heads and hierarchy) and positions. |
| **Attendance** | Clock in and out (office, remote or field); shifts and weekly schedules; public holidays; late, half-day and overtime detection; correction requests; HR adjustments with a mandatory reason; overtime claims (Manager → HR). |
| **Leave** | Configurable leave types and service-based entitlement policies; half days; attachments; Employee → Manager → HR approval; balances, carry-forward and audited adjustments; team calendar. |
| **Payroll (Malaysia)** | Salary structures; recurring and one-off components; EPF, SOCSO, EIS and PCB from versioned rules; proration; unpaid leave; overtime at Employment Act rates; YTD opening balances; maker-checker approval; payslips (HTML and PDF); reversals; statutory and EA/C.P.8D-basis reports. |
| **Recruitment** | Vacancies, candidates (with résumé upload), pipeline stages, interview panels and feedback, offers, and one-click hire into an employee record. |
| **Performance** | Review cycles, goals, self-assessment, manager review, acknowledgement and reminders. |
| **Training** | Programmes, sessions, self-registration and assignment, attendance, completion and certificates. |
| **Reports** | 12 reports (directory, movements, attendance, leave, payroll register, statutory, annual remuneration, recruitment, performance, training), each exportable to Excel, PDF or print and scoped to the viewer's permissions. |
| **Platform** | Notification centre; announcements; role and permission management; company and system settings; append-only audit log; health endpoint. |

## Tech stack

- **Next.js 16.5** (App Router, Server Components, Server Actions), React 19, TypeScript in strict mode.
- **Tailwind CSS 4**, shadcn/ui (Radix), Lucide icons, Recharts.
- **SQLite** (a local file, or [Turso](https://turso.tech) in production) with **Prisma 7** (driver adapter `libsql`) and SQL-level constraint triggers.
- **Zod 4** validation shared by forms (React Hook Form) and server actions.
- pdf-lib (payslip and report PDFs) and ExcelJS (XLSX export).
- **Vitest** (unit and integration) and **Playwright** (end-to-end).
- Docker multi-stage image with Next.js standalone output.

## Quick start (local development)

Prerequisites: Node.js 22 or newer (24 recommended). No database server is needed: local development uses a SQLite file (`prisma/dev.db`).

```bash
npm install
cp .env.example .env          # then fill in the three secrets (commands are in the file); DATABASE_URL defaults to a local SQLite file
# For local demo sign-in, also set ENABLE_DEMO_ACCOUNTS=true in .env
npm run db:setup              # migrations, Prisma client, demo data (185 employees, 11 months of payroll; see docs/DEMO_DATA.md)
npm run dev                   # http://localhost:3000  (use `npm run dev -- -p 3100` for another port)
```

`db:setup` loads **demo data** and refuses to run when `NODE_ENV=production`. For a real installation, use `npm run db:deploy && npm run db:bootstrap` instead (see [docs/DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md)).

## Demo accounts

These accounts exist **only** after running the demo seed. They can sign in only when `ENABLE_DEMO_ACCOUNTS=true` **and** `NODE_ENV` is not `production`. A production build refuses them with "Demo accounts are disabled in this environment."

All demo accounts share the password **`PeopleHub@2026`** (fictional, demo only).

| Role | Email | Person in the demo data | Access |
|---|---|---|---|
| Super Admin | `admin@ttraders.example` | Hafiz Iskandar, IT Manager | Users, roles, settings, audit; no salaries or decrypted identifiers |
| HR Admin | `hr.admin@ttraders.example` | Nurul Aisyah Hassan, HR Manager | Full HR, including payroll approval, policies, salaries and the employee lifecycle |
| HR Executive | `hr.exec@ttraders.example` | Mei Ling Tan, HR Executive | Operational HR: records, attendance, HR-stage leave, payroll preparation, recruitment and training; no approval or configuration rights |
| Department Manager | `manager@ttraders.example` | Daniel Lim Wei Jie, Production Manager | The 65-person Production department only |
| Employee | `employee@ttraders.example` | Siti Nur Amirah, Machine Operator, Line 1 | Own records only |

The demo is a manufacturing company with **185 active employees in 15 departments**, factory shifts (Day 08:00–17:00, Evening 16:00–00:00, Night 00:00–08:00 and weekly rotations), and linked attendance, leave, payroll, recruitment, performance and training history. Every employee has an `@ttraders.example` login with the same password, listed under Administration → Users.

Everything in it is fictional: the people, IC numbers (`YYMMDD-99-NNNN`), bank accounts and EPF/SOCSO numbers. `.example` is a reserved domain. Payroll figures are **demo calculations** that use unverified statutory rule versions. The full structure, shift configuration and record counts are in [docs/DEMO_DATA.md](docs/DEMO_DATA.md).

**Seed safety:** `npm run db:seed` replaces all data in the target database. It refuses to run when `NODE_ENV=production`. It also refuses when the database contains non-demo user accounts, unless you pass `npm run db:seed -- --force`. Run `npm run db:verify` afterwards for 17 read-only validation checks.

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` / `npm run typecheck` | ESLint and `tsc --noEmit` |
| `npm run cf:build` / `npm run cf:preview` | Build for Cloudflare Workers (OpenNext); preview it locally with Wrangler |
| `npm run deploy` | Build and deploy to Cloudflare Workers |
| `npm run db:migrate` | Create and apply a migration (development) |
| `npm run db:deploy` | Apply migrations to the database in `DATABASE_URL` (local file or Turso) |
| `npm run db:seed` | Reset and load demo data (non-production only; `-- --force` if non-demo users exist) |
| `npm run db:verify` | Validate the demo dataset (read-only, 17 checks) |
| `npm run db:bootstrap` | Production reference data plus one Super Admin (idempotent) |
| `npm run db:setup` | `db:deploy` + `prisma generate` + `db:seed` |
| `npm test` | All Vitest suites (unit + integration) |
| `npm run test:unit` / `npm run test:integration` | One Vitest project |
| `npm run test:e2e` | Playwright end-to-end suite |

## Testing

```bash
npm run test:unit          # pure calculation tests, no database needed
npm run test:integration   # uses DATABASE_URL_TEST (default file:./prisma/test.db); that database is WIPED and re-seeded
npm run test:e2e           # needs the demo database and ENABLE_DEMO_ACCOUNTS=true; reuses or starts a dev server on :3100
```

Current results: **96 Vitest tests** (55 unit, 41 integration) and **15 Playwright tests**, all passing. Details are in [docs/TESTING_GUIDE.md](docs/TESTING_GUIDE.md).

## Production deployment

```bash
cp .env.example .env               # set real secrets, APP_URL, BOOTSTRAP_ADMIN_*
docker compose run --rm migrate    # migrations + reference data + first Super Admin
docker compose up -d app
```

**Cloudflare Workers:** `npm run deploy` builds with OpenNext and deploys with Wrangler. It needs a Turso database, an R2 bucket and Workers secrets; see [Option C in the deployment guide](docs/DEPLOYMENT_GUIDE.md#4a-option-c-cloudflare-workers-opennext--turso--r2).

Production checklist (full detail in [docs/DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md)):

- `NODE_ENV=production` and `ENABLE_DEMO_ACCOUNTS=false`, and never load the demo seed.
- Strong, unique `DATA_ENCRYPTION_KEY`, `DATA_HASH_KEY` and `SESSION_SECRET`, kept in a secret manager. **Back up the encryption key**: without it, encrypted data cannot be recovered.
- HTTPS in front of the app; set `TRUST_PROXY=true` only behind your own proxy.
- A backed-up database (the `data` volume, or a Turso database) and a persistent, backed-up `FILE_STORAGE_DIR`.
- Verify every statutory rule version (Payroll → Statutory rules) before the first live payroll.
- Remove `BOOTSTRAP_ADMIN_PASSWORD` from the environment after the first run.

## Documentation

| Document | Contents |
|---|---|
| [PROJECT_OVERVIEW](docs/PROJECT_OVERVIEW.md) | Purpose, scope, users and modules |
| [SYSTEM_REQUIREMENTS](docs/SYSTEM_REQUIREMENTS.md) | Functional and non-functional requirements, with status |
| [SYSTEM_ARCHITECTURE](docs/SYSTEM_ARCHITECTURE.md) | Layers, request flow, folder structure, key decisions |
| [DATABASE_DESIGN](docs/DATABASE_DESIGN.md) | Entity-relationship diagrams, tables, constraints, encryption |
| [USER_ROLES_AND_PERMISSIONS](docs/USER_ROLES_AND_PERMISSIONS.md) | Permission catalogue and role matrix |
| [BUSINESS_WORKFLOWS](docs/BUSINESS_WORKFLOWS.md) | Leave, overtime, corrections, payroll, recruitment, performance, training, separation |
| [PAYROLL_CALCULATION](docs/PAYROLL_CALCULATION.md) | Pay formula, EPF, SOCSO, EIS, PCB, versioning and verification |
| [SECURITY_AND_PRIVACY](docs/SECURITY_AND_PRIVACY.md) | Controls, encryption, audit, PDPA |
| [DEPLOYMENT_GUIDE](docs/DEPLOYMENT_GUIDE.md) | Environment, Docker, bootstrap, backups, operations |
| [TESTING_GUIDE](docs/TESTING_GUIDE.md) | Test suites, how to run them, coverage |
| [DEMO_DATA](docs/DEMO_DATA.md) | Demo organisation, accounts, shifts, record counts, seed safety |
| [DEVELOPMENT_PROGRESS](docs/DEVELOPMENT_PROGRESS.md) | Status, decisions log, known issues |

## Known limitations

- **No email delivery.** Notifications are in-app only. Self-service "forgot password" produces a link only in development; in production, administrators issue one-time passwords from Administration → Users.
- **Statutory parameters need verification** against official KWSP, PERKESO and LHDN publications before live use. SOCSO and EIS use the band mid-point rule unless an official table is loaded.
- **EA forms and C.P.8D** are provided as a report with the underlying figures (Excel and PDF), not as the official LHDN form layouts or e-filing files. Bank payment files (e.g. for interbank GIRO) are not generated.
- **English only.** The locale setting controls number and date formats.
- **Single company.** Multi-entity payroll is out of scope.
- **Docker files are untested in this environment** (Docker was unavailable); the standalone server they package was built and smoke-tested directly.

See [docs/DEVELOPMENT_PROGRESS.md](docs/DEVELOPMENT_PROGRESS.md) for the complete list.
