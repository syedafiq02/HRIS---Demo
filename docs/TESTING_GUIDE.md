# Testing Guide — TTR PeopleHub

## 1. Suites

| Suite | Tool | Location | Needs | Count |
|---|---|---|---|---|
| Unit | Vitest | `tests/unit` | Nothing (pure functions) | 55 |
| Integration | Vitest | `tests/integration` | `DATABASE_URL_TEST` (**wiped and re-seeded on each run**) | 41 |
| End-to-end | Playwright (Chromium) | `tests/e2e` | Demo database on `DATABASE_URL`, `ENABLE_DEMO_ACCOUNTS=true`, an app on `E2E_BASE_URL` (default `http://localhost:3100`; started automatically if not running) | 15 |
| Static | `tsc --noEmit`, ESLint, `next build` | — | — | — |

**Latest run (2026-12-08):** unit 55/55, integration 41/41, e2e 15/15. Typecheck, lint, production build and `npm run db:verify` (17/17) are clean.

## 2. Running

```bash
npm run typecheck
npm run lint
npm run test:unit
npm run test:integration      # migrate + seed DATABASE_URL_TEST, then run
npm test                      # unit + integration
npx playwright install chromium   # first time only
npm run test:e2e
```

> **Windows:** run Vitest from PowerShell or CMD (or a shell whose drive-letter case matches the project path). Git Bash `/h/...` paths can make Vitest load its config twice ("Cannot read properties of undefined (reading 'config')").

The integration global setup refuses to run if `DATABASE_URL_TEST` equals `DATABASE_URL`.

## 3. What is covered

### Unit

| File | Covers |
|---|---|
| `statutory.test.ts` (28) | EPF band upper limits and rounding, rate categories (age, citizenship, threshold), SOCSO and EIS bands, ceilings and rounding, PCB progressive tax, rebates, categories, K2 estimation, additional remuneration, zakat offset, non-resident rate, minimum deduction. Hand-computed expectations. |
| `payroll-engine.test.ts` (12) | Gross, net and employer-cost reconciliation; rule-version tagging; proration with warning; unpaid leave and absence at basic ÷ 26 (with and without the setting); cap at basic; overtime by multiplier and its wage-base flags; bonus as additional remuneration (K1 and Kt split); voluntary EPF rate; EIS exemption; zakat; negative-net warning. |
| `attendance-calc.test.ts` (15) | Malaysia-time shift windows; overnight shifts; absent, present, late (grace) and open records; early leave and half day; half-day leave; overtime minimum; rest-day and public-holiday overtime; reversed clock times; Employment Act multipliers. |

### Integration (real SQLite database, `DATABASE_URL_TEST`)

| File | Covers |
|---|---|
| `auth.test.ts` (9) | Hashed session tokens, generic errors, lockout, per-email rate limit, demo gating, deactivated users, logout and idle expiry, single-use reset tokens, change-password checks. |
| `authorization.test.ts` (10) | Role capabilities, HR Admin vs HR Executive separation, Production Manager department scope, manager team scope (excluding self), employee isolation, no ciphertext in responses, audited reveals, payslip privacy, denied service calls, report catalogue scoping. |
| `attendance.test.ts` (4) | Clock in and out with lateness and overtime, duplicate blocking, correction flow with history, HR adjustment rules, deactivated users. |
| `leave.test.ts` (6) | Pending reservation and final deduction, overlap (service and database), balance, gender, notice and half-day rules, self and out-of-team approval refusal, rejection reason and release. |
| `payroll.test.ts` (5) | Calculate, maker-checker, payslip publication, reversal; later-period guard; one live run per period (database); no payroll access for the system admin; YTD openings in PCB and freezing. |
| `platform.test.ts` (7) | Encrypted identifiers and blind index; append-only audit log; no secrets in audit; candidate-to-employee hire; identifier reveal limited to HR. |

The integration seed (`prisma/seed.ts`) also runs every module's services end to end: 185 active employees in 15 departments, factory shift rotations, 11 months of payroll, leave, attendance, recruitment, performance and training.

### End-to-end (browser)

| File | Covers |
|---|---|
| `auth.spec.ts` (3) | Redirect to login, generic error, employee sign-in, sign-out and session invalidation. |
| `rbac.spec.ts` (4) | Employee gets 403 on HR, payroll, admin and statutory pages and sees no admin navigation; payslip PDF of an unknown ID is refused; manager sees "My Team" but not payroll or admin; HR admin cannot open user administration. |
| `admin.spec.ts` (5) | Create and delete a custom role; system roles not deletable; last-administrator protection; preferences save and appear in the audit log; invalid settings rejected with a field message; HR sees only permitted settings tabs and gets 403 on Company. |
| `self-service.spec.ts` (3) | Payslip view and PDF download (status, content type, `no-store`, `%PDF-` signature); leave page; announcements and notifications. |

E2E specs that write data clean up (the role test deletes its role) or re-save existing values.

## 4. Manual verification done during development

Each module was exercised in the browser as each role, with screenshots reviewed:

- **Exports:** payslip PDFs and report PDFs and XLSX were opened and inspected.
- **Payroll maker-checker:** the approve button is disabled for the preparer and the server refuses the approval.
- **Recruitment panels:** a panel interviewer can open only the applications they interview for.
- **Production build smoke test** (`node .next/standalone/server.js`):
  - health endpoint returns `ok`;
  - security headers are present, including HSTS;
  - demo accounts are refused.

## 5. Not yet covered by automated tests

- Full leave and overtime approval chains through the **browser** (covered at service level).
- Recruitment, performance and training UI flows (service-level coverage via seed and `platform.test.ts`).
- Visual regression, accessibility (axe) and load testing.
- Docker image build (Docker was unavailable in the development environment).

## 6. Adding tests

- Pure logic: add to `tests/unit`, with no database or network.
- Service behaviour: add to `tests/integration`. Use helpers in `tests/integration/helpers.ts` to get an `AuthContext` for a seeded user, and assume seeded data, never production data.
- UI: add a spec to `tests/e2e` using `login(page, "hr")` and `expectToast()` from `helpers.ts`. Prefer role and label selectors, and leave data as you found it.
