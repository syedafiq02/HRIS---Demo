# Project Overview — TTR PeopleHub

## Purpose

TTR PeopleHub is the internal HRIS for **TTraders Resources**, a single company in Malaysia. It replaces spreadsheets and email approvals with one system of record for people data, time, leave and pay, with workflows that respect Malaysian employment and statutory practice.

Tagline: *Empowering People. Simplifying Work.*

## Goals

1. **One source of truth** for employee records, organisation structure and employment history.
2. **Self-service** for employees: clock in, apply for leave, claim overtime, view payslips, enrol in training, complete reviews.
3. **Controlled approvals**: Employee → Manager → HR for leave and overtime, and maker-checker for payroll.
4. **Accurate Malaysian payroll** with traceable, versioned statutory rules (EPF, SOCSO, EIS, PCB/MTD).
5. **Privacy by design**: encryption of identifiers, least-privilege access, an audit trail and PDPA-aligned handling.
6. **Operational reporting** exportable to Excel and PDF.

## Users and portals

| Role | Who | What they do |
|---|---|---|
| **Super Administrator** | IT or system owner | Users, roles and permissions, company settings, organisation, configuration, audit log. Has no payroll or sensitive-identifier access by default (segregation of duties). |
| **HR Administrator** | HR team | Employee lifecycle, attendance, leave, payroll, recruitment, performance, training, HR and payroll reports. |
| **Manager** | Department heads and line managers | Team view, first-stage approvals (leave, overtime, corrections), team reviews and reports, interview panels. |
| **Employee** | All staff | Self-service: profile, attendance, leave, overtime, payslips, performance, training, announcements. |

Each role sees a navigation, dashboard and actions tailored to its permissions. **The server enforces every rule**; hiding a menu item is never the control.

## Modules

| Module | Scope |
|---|---|
| Dashboard | Role-specific KPIs, pending approvals, charts (headcount, attendance trend, leave by type, payroll trend), announcements. |
| Employees | Records, employment changes, contracts, documents, bank accounts, emergency contacts, sensitive-data reveal, onboarding and offboarding, separations. |
| Organisation | Departments (hierarchy, heads) and positions. |
| Attendance | Clocking, shifts, schedules, holidays, corrections, HR adjustments, overtime. |
| Leave | Types, policies, balances, applications, approvals, calendar, adjustments, yearly allocation. |
| Payroll | Components, salary structures, periods, variable items, YTD openings, runs, approval, payslips, reversal, statutory rule versions. |
| Recruitment | Vacancies, candidates, applications, interviews, feedback, offers, hiring. |
| Performance | Cycles, goals, self and manager reviews, acknowledgement. |
| Training | Programmes, sessions, enrolment, attendance, completion, certificates. |
| Reports | 12 scoped reports with XLSX, PDF and print export. |
| Notifications and announcements | In-app notification centre; targeted announcements. |
| Administration | Users, roles, organisation, settings, audit log. |

## Out of scope (this version)

- Filing with KWSP, PERKESO or LHDN, or submitting files to their portals. The system prepares the figures; people submit them.
- Official EA, C.P.8D and Form E layouts, and bank payment (GIRO) files.
- Email or SMS delivery, and single sign-on.
- Multi-company, multi-currency payroll, and non-Malaysian tax regimes.
- Native mobile apps (the web UI is responsive).

## Defaults

| Setting | Default |
|---|---|
| Time zone | Asia/Kuala_Lumpur (UTC+8). Attendance and payroll cut-offs use it. |
| Currency | MYR |
| Language | English (en-MY formats) |
| Daily rate divisor | 26 (Employment Act ordinary rate of pay) |
| Overtime multipliers | 1.5× normal day, 2× rest day, 3× public holiday |

All of these are configurable under Administration → Settings.

## Brand

| Token | Value |
|---|---|
| Primary navy | `#142B45` |
| Secondary navy | `#25496D` |
| Primary blue | `#2563EB` |
| Background | `#F3F6FA` |
| Surface | `#FFFFFF` |
| Text primary | `#172B43` |
| Text secondary | `#64748B` |
| Success | `#16A34A` |
| Warning | `#D97706` |
| Danger | `#DC2626` |

Status colours are reserved for states (approved, pending, rejected and so on) and are never reused as chart series colours.
