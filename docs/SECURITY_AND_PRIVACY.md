# Security and Privacy — TTR PeopleHub

PeopleHub holds personal data (identity numbers, salaries, bank accounts, medical-leave reasons). This document describes the controls in the code and what the operator must provide.

## 1. Authentication

| Control | Implementation |
|---|---|
| Password storage | bcrypt, cost 12. The plaintext is never logged or returned. |
| Password policy | At least 10 characters with upper case, lower case and a digit. Temporary passwords must be changed at first sign-in; the app shows only the change-password screen until then. |
| Sessions | Random 256-bit token in an `HttpOnly`, `SameSite=Lax`, `Secure` (production) cookie. Only its **SHA-256 hash** is stored. Absolute lifetime `SESSION_MAX_AGE_HOURS` (12 h) and idle timeout `SESSION_IDLE_MINUTES` (120 min). |
| Revocation | Sign out; sign out other devices (Account → Security); admin revocation; automatic on deactivation, password change and admin reset. |
| Brute force | Lockout for 15 minutes after 5 consecutive failures. Rate limits per email (10 per 15 min) and per IP (30 per 15 min, when `TRUST_PROXY=true`). The same generic error appears for unknown email and wrong password; a dummy hash check equalises timing. |
| Password reset | Single-use token, 30-minute expiry, stored as a hash, carried in the URL **fragment** (never sent to the server in a request line or written to access logs) and removed from history after load. All other outstanding tokens are invalidated on use. |
| Demo accounts | Flagged `isDemo`. Refused unless `ENABLE_DEMO_ACCOUNTS=true` and `NODE_ENV≠production`. Verified on a production build. |

## 2. Authorisation

- Permission-based RBAC with team scoping. See [USER_ROLES_AND_PERMISSIONS.md](USER_ROLES_AND_PERMISSIONS.md).
- Enforced in pages (HTTP 403), server actions and route handlers. Services re-check permissions and scope, so a missing UI check cannot expose data.
- Identifiers in URLs are UUIDs and are validated. Access is still checked per record, because knowing an ID grants nothing.
- Segregation of duties:
  - payroll maker-checker;
  - no approving one's own leave, overtime, corrections or balance adjustments;
  - no resetting one's own password through admin tools;
  - Super Admin has no payroll or sensitive-identifier access by default;
  - granting administrative roles requires `role.manage`;
  - the last administrator cannot be removed.

## 3. Data protection

| Data | Protection |
|---|---|
| IC, passport, tax number, bank account number | AES-256-GCM field encryption (`DATA_ENCRYPTION_KEY`), random IV per value. Masked display (last 4 digits). Reveal requires `employee.sensitive.view` (or one's own record) and is **audited per reveal**. |
| Duplicate detection for IC and passport | HMAC-SHA-256 blind index (`DATA_HASH_KEY`) on the normalised value; no decryption needed. |
| Uploaded files (documents, leave attachments, résumés, certificates) | Size limit (10 MB) and **magic-byte** type check. Encrypted at rest with AES-256-GCM, stored under random names with file mode 0600, plaintext SHA-256 recorded. Downloads are authorised per purpose, audited, and sent with `Cache-Control: private, no-store` and `nosniff`. |
| Payroll data | Visible only with `payroll.view` or to the employee themself. Payslip views and PDF downloads by others are audited. Snapshots hold masked identifiers only. |
| Report exports | Scoped like the report. Payroll reports need `reports.payroll`. Every export is audited with format and row count. |

## 4. Application security

| Area | Control |
|---|---|
| Input validation | Zod on the server for every action and route parameter; the same schemas run in the browser for feedback. |
| Injection | Prisma parameterised queries; the few raw SQL statements use tagged templates (parameterised). |
| XSS | React escaping; no `dangerouslySetInnerHTML` on user content. CSP: `default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `form-action 'self'`. Inline scripts are allowed because Next.js hydration needs them; nonce-based CSP is a possible hardening step. |
| CSRF | Server Actions check the Origin header against the host; cookies are `SameSite=Lax`; there are no state-changing GET handlers. |
| Clickjacking | `X-Frame-Options: DENY` and `frame-ancestors 'none'`. |
| Transport | HSTS (2 years, preload) in production. TLS terminates at your proxy or load balancer. |
| Open redirects | The post-login `next` parameter must be a same-site relative path. |
| Errors | Domain errors return their message; anything unexpected returns a generic message and is logged server-side without request bodies. |
| Logging | `logging.serverFunctions: false`, so Next.js never logs action arguments (passwords, IC numbers). Sensitive keys in audit `changes` are redacted (`[REDACTED]`) unless the entry is explicitly non-sensitive configuration. |
| Headers | `X-Content-Type-Options`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera, microphone, geolocation and payment off), `Cross-Origin-Opener-Policy`, no `X-Powered-By`. |
| Dependencies | Lockfile committed. Run `npm audit` in CI. |

## 5. Audit trail

- `audit_logs` records security events (sign-in success and failure, lockouts, resets, session revocation, reveals, downloads, exports), data changes, workflow decisions and configuration changes. Each entry records the actor, IP address (when trusted) and user agent.
- **Append-only:** a database trigger rejects UPDATE and DELETE.
- Viewable by `audit.view` (Administration → Audit Log) with filters for category, record type, user, text and dates.

## 6. PDPA (Personal Data Protection Act 2010) <a id="pdpa"></a>

The system supports the company's PDPA obligations. Policies and notices remain the company's responsibility.

| PDPA principle | Support in PeopleHub | Company action required |
|---|---|---|
| General and notice and choice | Data collected for employment purposes only. | Issue a PDPA notice to employees and candidates (bilingual), stating purposes, the classes of third parties (KWSP, PERKESO, LHDN, banks) and the right to access. |
| Disclosure | Access restricted by role and scope; exports audited. | Define who may receive exports; agreements with processors. |
| Security | Encryption, access control, audit, lockout, secure headers (this document). | Hosting security, backups, key management, staff training. |
| Retention | Records are kept; separated staff deactivated, not deleted. | Define retention periods (for example, payroll records 7 years for tax purposes) and run periodic reviews or deletion. A retention or purge tool is **not included**. |
| Data integrity | Self-service profile updates; HR edits audited; employment history. | Periodic data verification. |
| Access | Employees view their own profile, payslips, leave and attendance; masked identifiers revealable by the owner. | Process formal data access and correction requests. |

Candidates' résumés are personal data too. Remove unsuccessful candidates per your retention policy.

## 7. Operator responsibilities

1. Generate strong secrets and keep them in a secret manager. **Back up `DATA_ENCRYPTION_KEY` and `DATA_HASH_KEY` separately from database backups.** Losing them makes encrypted fields and files unrecoverable. Rotating them needs a re-encryption job, which is not included.
2. Serve only over HTTPS. Set `TRUST_PROXY=true` only behind a proxy that overwrites `X-Forwarded-For`.
3. Never load demo data in production. Keep `ENABLE_DEMO_ACCOUNTS=false`.
4. Encrypted, tested backups of the database and the upload volume.
5. Restrict database network access to the application.
6. Review the audit log, especially `SECURITY` events, and user and role assignments regularly.
7. Remove bootstrap credentials from the environment after first use.

## 8. Known gaps

- No multi-factor authentication or SSO.
- No email channel, so production password recovery is admin-driven.
- No automated key rotation or data-retention purge.
- CSP allows inline scripts (Next.js default without nonces).
- No formal penetration test has been performed.
