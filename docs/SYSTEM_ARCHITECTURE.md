# System Architecture — TTR PeopleHub

## 1. Overview

PeopleHub is a single Next.js 16 application, a modular monolith, backed by SQLite (a local file, or Turso/libSQL in production). UI, server actions, route handlers and domain services run in one Node.js process. Business rules live in plain TypeScript services that take an explicit authorisation context, so they are independent of the UI and directly testable.

```mermaid
flowchart LR
  B[Browser] -- HTTPS --> P[Reverse proxy / TLS]
  P --> N[Next.js server]
  subgraph N[Next.js server - Node.js]
    PX[proxy.ts<br/>cookie gate]
    RSC[Server Components<br/>pages and layouts]
    SA[Server Actions<br/>runAction pipeline]
    RH[Route handlers<br/>PDF, XLSX, files, health]
    SV[Domain services<br/>employees, leave, payroll ...]
    EN[Pure engines<br/>statutory, payroll, attendance]
    AU[Auth, RBAC and scope]
    AD[Audit and notifications]
  end
  SV --> DB[(SQLite / Turso)]
  SV --> FS[(Encrypted file store)]
  PX --> RSC & SA & RH
  RSC & SA & RH --> AU --> SV --> EN
  SV --> AD --> DB
```

## 2. Layers

| Layer | Location | Responsibility |
|---|---|---|
| Proxy | `src/proxy.ts` | Optimistic redirect to `/login` when no session cookie is present. Not a security boundary. |
| Pages (Server Components) | `src/app/(app)/**/page.tsx` | Call `requireAuth` or `requirePagePermission`, validate params (`assertUuidParam`, `sp*` helpers), load data through services, render. |
| Client components | `forms.tsx` files, `src/components/app` | Forms (React Hook Form + Zod), dialogs, confirmations, charts. They never decide access. |
| Server actions | `src/app/(app)/**/actions.ts` | Thin wrappers around `runAction(schema, raw, handler, { permission })`. |
| Route handlers | `src/app/api/**` | Binary responses: payslip PDF, report XLSX and PDF, file download, health. |
| Services | `src/server/services/*.ts` | Domain logic, permission and scope checks (`assertCan`, scope helpers), transactions, audit, notifications. |
| Engines | `src/server/payroll/*`, `src/server/attendance-calc.ts` | Pure calculations with no I/O, unit-tested. |
| Platform | `src/server/auth`, `audit.ts`, `notify.ts`, `src/lib/*` | Sessions, permissions, rate limits, crypto, time, money, validation. |
| Data | `prisma/schema.prisma`, `prisma/migrations` | Schema, SQL constraints, triggers. Prisma client generated to `src/generated/prisma`. |

## 3. Request flows

### 3.1 Page

1. `proxy.ts` redirects to `/login` if no `ph_session` cookie is present.
2. The page calls `requirePagePermission(...)`. This loads the session (token hash lookup, expiry and idle checks) and the user's permissions, then calls `forbidden()` if no listed permission is held. `forbidden()` renders `src/app/forbidden.tsx` with HTTP 403.
3. Services apply data scope. Managers see only their team; employees see only their own data.

### 3.2 Mutation (server action)

```
client form ──▶ action (use server) ──▶ runAction
                                         ├─ resolve session on the server (never trust the client)
                                         ├─ coarse permission check
                                         ├─ Zod validation (same schema as the form)
                                         ├─ service(ctx, input)  ── assertCan + scope + DB transaction
                                         │                         └─ audit() + notify() in the same transaction
                                         ├─ revalidatePath
                                         └─ map errors → safe message (DomainError text, or generic)
```

### 3.3 Files and exports

- **Uploads** are checked by size (10 MB) and magic bytes, encrypted with AES-256-GCM and written under `FILE_STORAGE_DIR` with a random name. Metadata, including a SHA-256 of the plaintext, is stored in `file_metadata`.
- **Downloads** (`/api/files/[id]`) check purpose-specific rights, then decrypt and stream with `no-store` and `nosniff`. Each download is audited.
- **Payslip PDF** and **report exports** reuse the HTML view's authorisation and are audited.

## 4. Folder structure

```
prisma/                 schema, migrations, seed (demo), bootstrap (production)
src/
  proxy.ts              cookie gate
  app/
    (auth)/             login, forgot and reset password
    (app)/              authenticated app shell + modules (one folder per module)
      admin/            users, roles, organization, settings, audit
    api/                files, payslips/[id]/pdf, reports/[key]/export, health
    forbidden.tsx       403 page
  components/
    ui/                 shadcn/ui primitives
    app/                app shell, form builder, dialogs, charts, payslip, ui-kit
  lib/                  db, env, crypto, money, time, format, validation schemas
  server/
    action.ts           runAction pipeline
    auth/               sessions, permissions, scope, rate limit, password
    services/           domain services
    payroll/            statutory engine, payroll engine, default rule versions
    pdf/, export/       PDF writer, payslip PDF, report XLSX/PDF
tests/
  unit/                 statutory, payroll engine, attendance calculator
  integration/          services against a real SQLite test database
  e2e/                  Playwright browser tests
```

## 5. Key design decisions

| Decision | Reason |
|---|---|
| Server-side sessions in the database (hashed tokens), not JWT | Immediate revocation (logout everywhere, deactivation, password reset), idle timeout, session list. |
| Permissions, not role names, in code | Roles are editable bundles. Every check names a permission such as `payroll.approve`. |
| Services take an `AuthContext` | Authorisation lives next to the data access it protects; it is testable without HTTP. |
| Cache Components disabled; dynamic rendering | Nearly every page is per-user and confidential; no session-derived data is cached on the server. |
| Integer sen for money | Avoids floating-point drift. Database columns are `Decimal`. |
| Versioned statutory parameters as data | Legislative changes become new effective-dated versions; historical payroll keeps its version. |
| Immutable payroll snapshots | Each payroll item stores its inputs, calculation and employee snapshot. Payslips never change when master data changes. |
| UTC instants, MYT business dates | `@db.Date` for business dates; helpers in `src/lib/time.ts` convert with `Asia/Kuala_Lumpur`. |
| Database-level constraints | Business-rule triggers (SQLite's equivalent of check constraints), a leave-overlap trigger and audit immutability triggers back up service rules. |
| Standalone output + Docker | Small runtime image without dev dependencies; a separate `tools` stage for migrations and bootstrap. |

## 6. Next.js 16 conventions used

- `proxy.ts` (formerly middleware); async `params` and `searchParams`; generated `PageProps<"/route">` and `RouteContext` types (`next typegen`).
- `forbidden()` via `experimental.authInterrupts`.
- `logging.serverFunctions: false`, so development logs never print action arguments (passwords, IC numbers).
- `output: "standalone"`; `serverExternalPackages` for `pg`, `exceljs`, `pdf-lib` and `bcryptjs`.
