# Demo Data — TTraders Resources (Manufacturing)

This file describes the dataset that `npm run db:seed` loads. It is for development, demos and testing only. Every person, identifier, bank account and company registration number in it is **fictional**. `.example` domains are reserved and do not deliver mail.

- Generator: [prisma/seed/workforce.ts](../prisma/seed/workforce.ts) (the organisation structure and people) and [prisma/seed.ts](../prisma/seed.ts) (the workflow history).
- Reference data (shifts, schedules, leave types, statutory rule versions): [prisma/seed/reference.ts](../prisma/seed/reference.ts).
- Validation: `npm run db:verify` runs 17 read-only checks against the database and exits non-zero if any check fails.

## Running the seed safely

| Command | What it does |
|---|---|
| `npm run db:seed` | Deletes **all** data in the target database and rebuilds the demo from scratch. |
| `npm run db:seed -- --force` | Same, even when the database contains non-demo user accounts. |
| `npm run db:verify` | Validates the loaded data and changes nothing. |

The seed refuses to run in two situations:

1. **`NODE_ENV=production`.** Use `npm run db:bootstrap` for a real installation instead.
2. **The database contains user accounts that are not demo accounts** (`isDemo = false`). This could be real data, so the seed stops unless you pass `--force` or set `SEED_FORCE_RESET=true`.

The integration test setup (`NODE_ENV=test`) bypasses the second check and seeds its own `DATABASE_URL_TEST` database.

The seed is **repeatable and deterministic**:

- It always rebuilds from fixed inputs and seeded pseudo-random generators, so it never creates duplicates.
- Identical runs on the same day produce the same people, numbers and records. Only internal UUIDs and audit timestamps differ.
- Date windows are relative to the day you run it: the last three completed payroll months, attendance from the first of those months to yesterday, and leave and recruitment dates around today. Re-seeding later moves the windows forward.

## Demo accounts

All accounts, including every one of the 185 employee logins, use the password **`PeopleHub@2026`**. Demo accounts can sign in only when `ENABLE_DEMO_ACCOUNTS=true` and `NODE_ENV` is not `production`.

| Role (system role key) | Email | Person | What they see |
|---|---|---|---|
| Super Admin (`SUPER_ADMIN`) | `admin@ttraders.example` | Hafiz Iskandar, IT Manager | Users, roles, settings, audit logs. No salaries and no decrypted identifiers. |
| HR Admin (`HR_ADMIN`) | `hr.admin@ttraders.example` | Nurul Aisyah Hassan, HR Manager | Everything in HR: approves payroll, configures policies, manages salary and the employee lifecycle. |
| HR Executive (`HR_EXECUTIVE`) | `hr.exec@ttraders.example` | Mei Ling Tan, HR Executive | Operational HR: records, attendance, HR-stage leave, payroll preparation, recruitment and training. No approvals of pay, policy or configuration. |
| Department Manager (`MANAGER`) | `manager@ttraders.example` | Daniel Lim Wei Jie, Production Manager | All 65 Production staff: direct reports plus the department they head. |
| Employee (`EMPLOYEE`) | `employee@ttraders.example` | Siti Nur Amirah, Machine Operator on Line 1 (day shift) | Own records only. |

The other people managers (supervisors, line leaders and department heads, 32 in total) have the `MANAGER` role. Everyone else has `EMPLOYEE`. Accounts of historical employees are inactive.

## Headcount — 185 active employees

Active means a status of `ACTIVE`, `PROBATION` or `ON_LEAVE`. The 11 historical employees (9 `RESIGNED`, 2 `TERMINATED`) are kept for turnover history and payroll, and are **not** counted.

| Code | Department | Active | Positions (count) |
|---|---|---:|---|
| PROD | Production | 65 | Production Manager 1, Production Supervisor 4, Line Leader 8, Machine Operator 30, Assembly Operator 12, Production Technician 6, Packaging Operator 4 |
| WH | Warehouse & Inventory | 18 | Warehouse Manager 1, Warehouse Supervisor 2, Inventory Executive 2, Storekeeper 5, Forklift Operator 8 |
| QC | Quality Control | 15 | QC Manager 1, QC Supervisor 2, QA Executive 2, Quality Inspector 8, Laboratory Technician 2 |
| MAINT | Maintenance | 12 | Maintenance Manager 1, Maintenance Supervisor 1, Mechanical Technician 6, Electrical Technician 4 |
| LOG | Logistics & Distribution | 12 | Logistics Manager 1, Logistics Executive 2, Delivery Coordinator 2, Driver 7 |
| ENG | Engineering | 10 | Engineering Manager 1, Process Engineer 3, Production Engineer 3, Industrial Engineer 3 |
| HR | Human Resources | 8 | HR Manager 1, HR Executive 3, Payroll Executive 1, HR Assistant 3 |
| SALES | Sales & Marketing | 8 | Sales Manager 1, Sales Executive 5, Marketing Executive 2 |
| FIN | Finance & Accounting | 7 | Finance Manager 1, Accountant 2, Accounts Executive 2, Finance Assistant 2 |
| PROC | Procurement & Purchasing | 7 | Procurement Manager 1, Purchasing Executive 4, Procurement Assistant 2 |
| ADMIN | Administration | 6 | Administration Manager 1, Administrative Executive 2, Administrative Assistant 3 |
| HSE | Health, Safety & Environment | 5 | HSE Manager 1, Safety Officer 2, Safety Assistant 2 |
| RND | Research & Development | 5 | R&D Manager 1, Research Executive 2, Product Development Technician 2 |
| IT | IT & Technical Support | 4 | IT Manager 1, System Administrator 1, IT Support Technician 2 |
| MGMT | Management | 3 | General Manager 1, Operations Manager 1, Factory Manager 1 |
| | **Total** | **185** | 58 positions |

### Workforce mix

- **Employment type:** Permanent 155, Contract 20, Temporary 9, Intern 1.
- **Status:** Active 168, Probation 15 (recent hires), On Leave 2 (one on maternity leave, one on extended hospitalisation leave).
- **Citizenship:** 172 Malaysian citizens and 13 foreign workers (Nepal, Bangladesh, Indonesia, Myanmar, Vietnam) on contract, with fictional passport numbers.
- **Notice period:** two employees are serving notice. One resignation is approved and has an off-boarding checklist; the other is pending HR review.

## Reporting structure

```
General Manager
├── Operations Manager ── Warehouse, Logistics, Procurement heads
├── Factory Manager ──── Production, QC, Maintenance, Engineering, HSE heads
└── HR, Finance, Sales & Marketing, Administration, IT, R&D heads
```

- There is a single top-level employee (the General Manager) and no reporting cycles. Every active employee reports to an active manager, and every department has a head.
- **Production lines.** The Production Manager has four Production Supervisors, one per line. Each line has two Line Leaders (teams A and B). Operators report to their line leader, and Production Technicians report to the supervisor.

| Line | Schedule | Supervisor | Line Leaders | Machine Op. | Assembly Op. | Packaging Op. | Technicians |
|---|---|---:|---:|---:|---:|---:|---:|
| Line 1 | Fixed day shift (`PROD_DAY`) | 1 | 2 | 8 | 3 | 1 | 2 |
| Line 2 | 3-shift rotation, offset 0 | 1 | 2 | 8 | 3 | 1 | 2 |
| Line 3 | 3-shift rotation, offset 1 | 1 | 2 | 7 | 3 | 1 | 1 |
| Line 4 | 3-shift rotation, offset 2 | 1 | 2 | 7 | 3 | 1 | 1 |

Lines 2–4 are offset from each other, so in any week one line covers each of the Day, Evening and Night shifts. The line and team appear in each employee's hire record in employment history (for example "Line 2 · Team 2B"). The database has no separate team table.

## Shifts and work schedules

All shifts and schedules can be edited in **Attendance → Shifts / Schedules**, and an individual day can be overridden in **Shift assignments**.

| Shift | Hours | Unpaid break deducted | Grace | Half day below |
|---|---|---|---|---|
| `DAY` Day Shift | 08:00–17:00 | 60 min | 10 min | 4 h |
| `EVENING` Evening Shift | 16:00–00:00 (ends next day) | 45 min | 10 min | 3.5 h |
| `NIGHT` Night Shift | 00:00–08:00 | 45 min | 10 min | 3.5 h |
| `SAT_FACTORY` Saturday (factory) | 08:00–12:00 | — | 10 min | 2 h |
| `OFFICE` Office Hours | 09:00–18:00 | 60 min | 10 min | 5 h |
| `EARLY` Early (operations) | 08:00–17:00 | 60 min | 10 min | 5 h |
| `SAT_HALF` Saturday half day | 09:00–13:00 | — | 10 min | 2 h |

| Schedule | Used by | Pattern | Rest days | Employees |
|---|---|---|---|---:|
| `PROD_DAY` | Production Line 1 and the Production Manager | Day shift Mon–Fri + Saturday 08:00–12:00 | Sunday | 18 |
| `PROD_ROT` | Production Lines 2–4, QC inspectors on the line, rotating maintenance technicians | Weekly rotation Day → Evening → Night (Mon–Fri) | Sat, Sun | 57 |
| `WH_ROT` | Warehouse supervisors, storekeepers, forklift operators | Weekly alternation Day ↔ Evening (Mon–Fri) | Sat, Sun | 15 |
| `OPS` | QC, maintenance, engineering, HSE, logistics, inventory | 08:00–17:00 Mon–Fri + Saturday 09:00–13:00 | Sunday | 47 |
| `STD` (default) | Corporate departments | 09:00–18:00 Mon–Fri | Sat, Sun | 48 |

**How rotations are stored.** A rotation is stored as one shift assignment per working day. The seed generates these from the first payroll month until four weeks ahead, with each line's offset applied (`ROTATIONS` in `workforce.ts`). If no assignment exists for a day, the schedule's weekly pattern applies.

**Allowances and overtime eligibility:**

- **Shift allowance:** RM200 a month for rotating staff, RM250 for rotating line leaders and supervisors.
- **Attendance allowance:** RM100 for non-temporary production and warehouse staff, RM80 for QC inspectors and lab technicians.
- **Overtime eligibility:** staff, leads and supervisors earning RM4,000 or less a month. Department heads and executives are not eligible.
- **Overtime rates:** normal-day overtime is paid at 1.5×, rest-day overtime at 2.0× and public-holiday overtime at 3.0×, as fixed in the attendance calculation.

## Related records (as seeded)

These counts come from a run on 2026-12-08. They change slightly with the seeding date.

| Area | Records |
|---|---|
| Attendance | 13,151 daily records over 98 days for all 185 active employees. Includes 1,068 late, 164 absent, 5 half day and 305 on leave. Rest-day overtime Saturdays and a public-holiday maintenance shift are included, and staff whose shift is under way have already clocked in today. |
| Corrections | 12 missed clock-out requests through the real workflow: 6 approved, 2 rejected, 4 pending. Plus one HR adjustment for a biometric terminal outage. |
| Overtime | 851 claims, mostly approved, some rejected. Recent claims are pending manager, pending HR, approved or rejected. |
| Leave | 1,111 balances for the current year, with annual-leave carry-forward. 448 requests: approved, rejected, cancelled, pending with the manager and pending with HR. 854 approval records. |
| Payroll | 11 monthly runs from January to November. Jan–Sep are locked, Oct is paid and Nov is approved. The December period is open with year-end bonus entries. 1,891 payslips in total. Variable items include commission, line output incentive, staff loans, medical claims, salary advance recovery and a March performance bonus. |
| Recruitment | 10 vacancies: 5 open, 1 on hold, 1 draft and 3 filled. 30 applications covering every stage, 11 interviews with feedback, 2 offers sent and 4 hires linked to their employee records. |
| Performance | 2025 annual review (closed, acknowledged), 2026 mid-year review (closed) and 2026 annual review (active: goals set, self-assessments and manager reviews partly done). 1,015 KPI goals tailored to each function. |
| Training | 10 programmes:<br>• Completed: safety induction, forklift refresher (with certificates), ISO 9001 internal auditor, first aid, PDPA.<br>• In progress: 5S & Lean.<br>• Upcoming: First-Time Manager, Advanced Excel (full, with a waitlist), LOTO, chemical handling (planned).<br>219 enrolments with session attendance, and 31 certificates. |
| Other | Employment history (hire, confirmation, contract renewal, status and exit records), contracts for every non-permanent employee, salary history (previous salary plus the 2026 increment), bank accounts, emergency contacts, onboarding and off-boarding checklists, and 6 announcements. |

## Fictional identifiers

| Field | Format |
|---|---|
| Employee number | `TTR-EMP-0001`, numbered in order of joining date |
| IC number | `YYMMDD-99-NNNN`. Place-of-birth code 99 is not a real state code. |
| Passport | `XD` + 7 digits |
| EPF / SOCSO numbers | `EPF-DEMO-#####` / `SOC-DEMO-#####` |
| Income tax number | `SG 2…` (fictional) |
| Bank account | `99` + 10 digits, at named Malaysian banks (not real accounts) |
| Phone | `+60 1X-000 ####` |
| Email | Work `@ttraders.example`, personal `@mail.example`, candidates `@candidate.example` |
| Address | "Jalan Contoh" or "Taman Demo" in Selangor towns. Foreign workers use the company hostel ("Asrama Pekerja TTR"). |
| Company registration, EPF, SOCSO and LHDN employer numbers | Placeholders marked "(DEMO)" |

## Statutory figures are demo calculations

EPF, SOCSO, EIS and PCB amounts in the demo payroll come from the statutory rule versions seeded in `reference.ts`. These versions are marked **unverified**, and every payroll item carries the warning "not yet verified". The figures show how the calculation engine works. They are **not** confirmed official rates or schedules.

Before any real payroll is processed, an HR Admin must check each rule version against the current official KWSP, PERKESO and LHDN schedules and mark it verified. See [PAYROLL_CALCULATION.md](PAYROLL_CALCULATION.md).
