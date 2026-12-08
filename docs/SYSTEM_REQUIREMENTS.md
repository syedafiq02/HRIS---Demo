# System Requirements — TTR PeopleHub

Status key: **Done** = implemented and verified by tests or by in-app checks. **Partial** = implemented with a stated gap. **Not done** = not implemented.

## 1. Runtime requirements

| Component | Requirement |
|---|---|
| Node.js | 22 LTS or newer (developed on 24) |
| Database | SQLite via libSQL: a local file (single server) or a Turso database (several instances or serverless hosts). No database server to install. |
| Browser | Current Chrome, Edge, Firefox or Safari; responsive down to mobile width |
| Container (optional) | Docker 24+ with Compose v2 |
| Server sizing (≈50–300 staff) | 2 vCPU, 2–4 GB RAM for the app; storage for the database file and uploads |

## 2. Functional requirements

### 2.1 Authentication and access

| ID | Requirement | Status |
|---|---|---|
| AUTH-1 | Email and password sign-in with bcrypt-hashed passwords | Done |
| AUTH-2 | Server-side sessions; revocable; absolute and idle timeouts | Done |
| AUTH-3 | Account lockout after 5 failed attempts (15 minutes); per-email and per-IP rate limits | Done |
| AUTH-4 | Password policy (≥10 characters, upper, lower, digit); forced change of temporary passwords | Done |
| AUTH-5 | Password reset by token | Partial: tokens work, but there is no email delivery. In production, admins issue one-time passwords. |
| AUTH-6 | Users can see their sessions and sign out other devices | Done |
| AUTH-7 | Demo accounts disabled in production | Done (verified on the production build) |
| RBAC-1 | Permission-based authorisation on every page, action and API route | Done |
| RBAC-2 | Team scoping for managers (direct reports, plus everyone in departments they head) | Done |
| RBAC-3 | Editable roles; system roles protected; at least one administrator always remains | Done |

### 2.2 Employees and organisation

| ID | Requirement | Status |
|---|---|---|
| EMP-1 | Create and edit employees, with an optional login and one-time password | Done |
| EMP-2 | Encrypted IC, passport, tax and bank numbers; masked by default; audited reveal | Done |
| EMP-3 | Duplicate IC and passport detection without decrypting (blind index) | Done |
| EMP-4 | Employment history (promotion, transfer, salary change, confirmation) | Done |
| EMP-5 | Documents with encrypted storage and authorised download | Done |
| EMP-6 | Emergency contacts and bank accounts | Done |
| EMP-7 | Separation (resignation, termination and others) with approval and an offboarding checklist | Done |
| EMP-8 | Employee self-service profile updates for permitted fields | Done |
| ORG-1 | Departments with hierarchy and head; positions | Done |

### 2.3 Attendance

| ID | Requirement | Status |
|---|---|---|
| ATT-1 | Clock in and out with work mode (office, remote, field) and IP capture | Done |
| ATT-2 | Shifts (including overnight), weekly schedules, per-day assignments, holidays | Done |
| ATT-3 | Late, half-day, early-leave and overtime detection in Malaysia time | Done |
| ATT-4 | Correction requests approved by the manager or HR; original values kept | Done |
| ATT-5 | HR adjustments with a mandatory reason | Done |
| ATT-6 | Overtime claims capped by clocked overtime; Manager → HR approval | Done |
| ATT-7 | Geofencing or biometric devices | Not done |

### 2.4 Leave

| ID | Requirement | Status |
|---|---|---|
| LV-1 | Configurable leave types (paid, attachment, half day, notice, max days, gender, approval flow) | Done |
| LV-2 | Entitlement by length of service and employment type, prorated in the joining year | Done |
| LV-3 | Apply, cancel, Employee → Manager → HR approval; balance deducted at final approval | Done |
| LV-4 | No overlapping leave (enforced in the database) | Done |
| LV-5 | Working-day counting that excludes rest days and holidays, as configured | Done |
| LV-6 | Balance adjustments (audited), yearly allocation, carry-forward | Done |
| LV-7 | Team leave calendar | Done |

### 2.5 Payroll

| ID | Requirement | Status |
|---|---|---|
| PAY-1 | Salary components with statutory flags (EPF, SOCSO, EIS, taxable, additional remuneration) | Done |
| PAY-2 | Effective-dated salary structures | Done |
| PAY-3 | EPF, SOCSO, EIS and PCB from versioned, effective-dated rules; verification flag | Done |
| PAY-4 | Proration, unpaid leave and absence deductions, overtime | Done |
| PAY-5 | Variable (one-off) items per period | Done |
| PAY-6 | YTD opening balances for mid-year go-live | Done |
| PAY-7 | Maker-checker: the preparer or submitter cannot approve | Done |
| PAY-8 | Payslips (HTML and PDF), published on approval | Done |
| PAY-9 | Paid → locked; reversal by a reversal run | Done |
| PAY-10 | Statutory contribution report; annual remuneration report (EA and C.P.8D basis) | Done (data reports, not official form layouts) |
| PAY-11 | Bank payment file, e-filing formats | Not done |

### 2.6 Recruitment, performance, training

| ID | Requirement | Status |
|---|---|---|
| REC-1 | Vacancies, candidates with résumé, pipeline stages with history | Done |
| REC-2 | Interviews with panel, feedback and recommendation | Done |
| REC-3 | Offers and hiring into an employee record | Done |
| PERF-1 | Cycles, goals, self-assessment, manager review, acknowledgement | Done |
| PERF-2 | Reminders before due date | Done (in-app) |
| TRN-1 | Programmes, sessions, self-registration and assignment | Done |
| TRN-2 | Attendance, completion, certificates | Done |

### 2.7 Reports, notifications, administration

| ID | Requirement | Status |
|---|---|---|
| RPT-1 | 12 reports, scoped by permission | Done |
| RPT-2 | Export to XLSX and PDF, plus print; exports audited | Done |
| NTF-1 | In-app notifications with unread count, links and mark-as-read | Done |
| NTF-2 | Email notifications | Not done (the setting is stored for future use) |
| ANN-1 | Announcements: company-wide or per department, pinned, with expiry | Done |
| ADM-1 | User management: create, roles, deactivate, reset password, unlock, revoke sessions | Done |
| ADM-2 | Role and permission editor | Done |
| ADM-3 | Company profile, system preferences, leave, attendance and payroll configuration | Done |
| AUD-1 | Append-only audit log with filters | Done |

## 3. Non-functional requirements

| ID | Requirement | Status |
|---|---|---|
| NFR-1 | TypeScript strict; ESLint clean | Done |
| NFR-2 | Input validation on the server for every mutation (Zod) | Done |
| NFR-3 | No sensitive data in URLs, logs or error responses | Done (server-function argument logging disabled; errors mapped to safe messages) |
| NFR-4 | Security headers: CSP, frame denial, HSTS in production | Done |
| NFR-5 | Responsive UI; accessible labels; keyboard-operable dialogs | Done (Radix primitives); no formal WCAG audit yet |
| NFR-6 | Money in integer sen; no floating-point accumulation in pay | Done |
| NFR-7 | Times stored in UTC; business dates in Asia/Kuala_Lumpur | Done |
| NFR-8 | Container image; health endpoint | Done (image files written; Docker build not run in the development environment) |
| NFR-9 | Automated tests: unit, integration and e2e | Done (94 Vitest + 15 Playwright) |
| NFR-10 | Database integrity: business-rule triggers, leave-overlap trigger, immutable audit trigger | Done |
