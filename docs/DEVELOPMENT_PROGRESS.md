# Development Progress — TTR PeopleHub

_Last updated: 2026-12-08_

Status key: **Done** = implemented and verified (tests or in-app checks named in the last column).

## Status summary

| Area | Status | Verified by |
|---|---|---|
| Scaffold (Next.js 16.5, TS strict, Tailwind 4, shadcn/ui) | Done | `tsc --noEmit`, ESLint, `next build` clean |
| Database schema (70 models), 5 migrations, SQL constraints and triggers | Done | Migrations applied; constraint tests in integration suite |
| Field and file encryption (AES-256-GCM), blind index | Done | `platform.test.ts`, `authorization.test.ts` |
| Authentication (sessions, lockout, rate limits, reset tokens, forced change, demo gating) | Done | `auth.test.ts` (9), `auth.spec.ts` (3), production-build check |
| RBAC and team scope (pages, actions, route handlers), incl. HR Executive role | Done | `authorization.test.ts` (10), `rbac.spec.ts` (4) |
| Audit log (append-only, redaction) and audit UI | Done | `platform.test.ts`, `admin.spec.ts` |
| Statutory engine (EPF, SOCSO, EIS, PCB, versioned) | Done | `statutory.test.ts` (28) |
| Payroll engine | Done | `payroll-engine.test.ts` (12) |
| Payroll workflow (runs, maker-checker, payslips, pay, lock, reversal, YTD openings) | Done | `payroll.test.ts` (5), in-app checks |
| Attendance (clocking, calc, corrections, HR adjust, overtime) | Done | `attendance-calc.test.ts` (15), `attendance.test.ts` (4) |
| Leave (types, policies, balances, two-stage approval, calendar) | Done | `leave.test.ts` (6) |
| Employees (records, sensitive reveal, documents, lifecycle, separation) | Done | Integration + in-app checks |
| Recruitment, performance, training | Done | `platform.test.ts`, seed, in-app checks per role |
| Reports (12) and export (XLSX, PDF, print) | Done | Exported files opened and inspected |
| Notifications and announcements | Done | `self-service.spec.ts`, in-app checks |
| **UI**: all modules, including administration (users, roles, organisation, settings, audit) | Done | Screenshots per role; `admin.spec.ts` (5) |
| Manufacturing demo dataset (185 active, 15 departments, shifts, linked history) | Done | `npm run db:verify` 17/17; integration suite reseeds and passes |
| Playwright e2e | Done | 15/15 passing (2026-12-08) |
| Docker / docker-compose / `.env.example` | Done (written) | Standalone server built and smoke-tested; **Docker build not run (Docker unavailable)** |
| Documentation set (README + 12 docs) | Done | — |

**Test totals:** Vitest 96/96 (55 unit + 41 integration); Playwright 15/15.

## Recent changes (this session)

### 2026-12-08 — Factory demo data and HR Executive role

- **Demo dataset rebuilt** for a manufacturing company. Details are in [DEMO_DATA.md](DEMO_DATA.md).
  - 185 active employees across 15 departments matching the target headcounts, plus 11 historical leavers.
  - 58 positions.
  - The Production department has 4 lines, each with a supervisor, 2 line leaders, operators, technicians and packers.
  - Fictional Malaysian profiles with IC, bank, EPF and SOCSO placeholders, emergency contacts, contracts and salary history.
  - Employee numbers use the format `TTR-EMP-0001`.
- **Workforce generator.** [prisma/seed/workforce.ts](../prisma/seed/workforce.ts) defines the structure. It is deterministic and validates headcounts, unique emails and acyclic reporting before writing.
- **Seed history.** [prisma/seed.ts](../prisma/seed.ts) builds the history through the real services:
  - attendance with lates, absences, rest-day and holiday overtime, and corrections
  - leave at every status, with approval trails
  - 11 payroll runs through maker-checker
  - recruitment pipeline and hires
  - three performance cycles and ten training programmes
- **Seed safety.** The seed refuses to run in production. It also refuses when non-demo users exist, unless `--force` is given.
- **`npm run db:verify`** ([scripts/verify-demo-data.ts](../scripts/verify-demo-data.ts)) runs 17 read-only checks.
- **Shifts.** New `DAY`, `EVENING`, `NIGHT` and `SAT_FACTORY` shifts. New schedules: `PROD_DAY`, `PROD_ROT` (3-shift weekly rotation) and `WH_ROT` (2-shift). Rotations are stored as per-day shift assignments.
- **Allowance.** New salary component `ATTEND_ALW` (attendance allowance).
- **New system role `HR_EXECUTIVE`.** Operational HR without approval or configuration rights. It is selectable in the employee form, and granting it requires `role.manage`.
  - `hr.exec@` now holds this role instead of a second HR Admin, so payroll maker-checker is also split by role.
- **Temporary employment.** New `EmploymentType.TEMPORARY` value (migration `20261208090000_temporary_employment_type`). It requires a contract end date, like `CONTRACT`.
- **Employee numbering.** `nextEmployeeNo` produces `TTR-EMP-####` and continues from legacy `TTR-####` numbers.
- **Tests updated for the new personas:**
  - The demo manager is now the Production Manager.
  - The demo employee and the line peer (`izzati.roslan@`) work the 08:00–17:00 DAY shift.
  - The PCB additional-remuneration assertion uses a taxable earner.
  - New tests separate HR Admin from HR Executive and cover department-head scope.

### Earlier

- **Administration UI:**
  - Users: create and edit, roles, link employee, one-time password, reset, unlock, sign out everywhere.
  - Roles: grouped permission editor, duplicate, delete.
  - Organisation: departments and positions.
  - Settings: company, preferences, leave types and policies, shifts, schedules, holidays, payroll links.
  - Audit log with filters.
  - `/admin` redirects to the first permitted screen.
- `listUsers` and `listRoles` now assert permissions in the service. The user `employeeId` is UUID-validated.
- Zod errors thrown inside services now map to their message instead of a generic error.
- **Broken notification links fixed:** `/profile`, `/attendance/corrections`, `/attendance/overtime` and `/leave/approvals` now point to `/account`, `/approvals` and `/attendance`. Existing development rows were updated.
- Checkbox shows an indeterminate state (used by "Select all" in the role editor).
- **Lint:** removed synchronous `setState` in effects (clock card, reset-password page).
- **Build:** `turbopackIgnore` on the storage path, so standalone output no longer traces the whole project.
- **Honest messaging:**
  - In production, "forgot password" tells the user to contact an administrator, because there is no email channel.
  - The email-notification setting is labelled as stored for future use.
  - The manager scope description now matches the code (direct reports plus departments headed).
- Unit tests for the payroll engine and attendance calculator; Playwright config and four specs.

## Decisions log

- **Custom DB sessions instead of JWT:** needed for revocation and idle timeout.
- **Cache Components disabled:** every page is per-user and permission-dependent.
- **Statutory parameters are data:** versioned and seeded `isVerified = false`; payroll warns until verified.
- **SOCSO and EIS** use the band mid-point rule by default. An official table can be loaded in a new version.
- **The Super Admin has no payroll or sensitive-identifier access** by default (segregation of duties).
- **Maker-checker** on payroll: the preparer or submitter cannot approve.
- **YTD opening balances** exist because a mid-year go-live otherwise under-deducts PCB.
- **Leave cannot cross calendar years** (balances are per year).
- **Demo seed resets rather than upserts:** rebuilding from fixed inputs is the simplest way to stay deterministic and free of duplicates. Guarded against production and against databases with real users.
- **Production lines and teams are not a schema entity:** they are expressed through reporting lines (supervisor → line leader → operators), schedules and employment-record remarks. This avoided a schema change for demo purposes.
- **Rotations are materialised as shift assignments**, so the existing attendance engine, roster UI and per-day overrides work unchanged.
- **Manager scope = direct reports + departments headed** (not the full reporting chain). Deeper visibility comes from department headship.
- **Rule version selection** uses the payroll period's end date.

## Known limitations

1. **No email or SMS delivery.** Notifications are in-app. Production password recovery goes through an administrator (one-time password).
2. **Statutory parameters require verification** by an authorised payroll officer. TP1 and TP2 declarations, the returning-expert programme and employer-borne tax are not modelled.
3. **EA, C.P.8D and Form E** are produced as data reports, not official layouts. No KWSP, PERKESO or LHDN e-filing files and no bank GIRO file are generated. The system never files with agencies.
4. **No MFA or SSO**, no key rotation tool, no data-retention purge tool.
5. **Docker image not built in this environment.** Build and test it in staging.
6. English UI only; single company; MYR only.
7. E2E coverage does not yet include full browser-driven approval chains, or the recruitment, performance and training UIs (service-level coverage exists).
8. No accessibility audit, load test or penetration test has been performed.
9. **Demo data:**
   - There is no line or team field. Line membership comes from reporting lines and history remarks.
   - Rotation patterns are seed configuration, not an in-app rotation designer. Rosters can be edited per day.
   - All demo logins share one password.
   - Date windows are relative to the seeding date.

## Suggested next steps

1. Email delivery (SMTP or a provider) for notifications and password reset.
2. Load the official SOCSO and EIS contribution tables as rule-version overrides; verify all versions.
3. Bank payment file and LHDN-format exports (CP39, EA) once formats are confirmed with the bank and LHDN.
4. MFA (TOTP) for admin and HR roles.
5. E2E specs for leave, overtime and payroll approval chains; an axe accessibility check.
6. Data-retention tooling (candidate purge, archival).

## Development environment notes

- `next dev` logs server-function arguments by default (which would include passwords). Disabled with `logging.serverFunctions: false`.
- On Windows, run Vitest from PowerShell or CMD. Git Bash `/h/...` paths can make Vitest load twice.
- Prisma emits one `pg` deprecation warning during large `createMany` chunking; it does not come from application code.
- Local development in this workspace used a project-local PostgreSQL on port 5433 and the dev server on port 3100.
- **Restart `next dev` after `prisma generate` or a migration that changes an enum.** A running dev server keeps the old Prisma client in memory and fails with errors such as `Value 'TEMPORARY' not found in enum 'EmploymentType'`.
