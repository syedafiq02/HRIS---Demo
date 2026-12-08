# User Roles and Permissions — TTR PeopleHub

## 1. Model

- A **permission** is a single capability, such as `leave.approve.team`. Code checks permissions, never role names.
- A **role** is a named bundle of permissions. Users can hold several roles; their permissions are combined.
- **Scope** is applied in addition to permissions:
  - `.self`: the signed-in user's own records.
  - `.team`: the user's management scope, meaning the user's **direct reports** plus everyone in a department the user **heads**. A manager is never in their own scope, so they cannot approve their own requests. Indirect reports are visible only through department headship.
  - `.all`: the whole company.
- Authorisation is enforced on the **server**, in three places:
  1. **Pages**: `requirePagePermission()` returns HTTP 403 (the "You don't have access to this page" screen).
  2. **Server actions**: `runAction(..., { permission })` checks permissions, then the service calls `assertCan()` and applies scope.
  3. **Route handlers** (PDF, exports, files) apply the same service checks.
- Hiding menu items is only a convenience. Every hidden action is also refused by the server, which the e2e suite verifies (`tests/e2e/rbac.spec.ts`).

## 2. System roles

| Role | Key | Intended holder | Summary |
|---|---|---|---|
| Super Administrator | `SUPER_ADMIN` | IT or system owner | Users, roles, settings, organisation, configuration, audit, HR visibility. **No payroll processing or approval and no sensitive-identifier reveal by default** (segregation of duties). |
| HR Administrator | `HR_ADMIN` | HR team | Full HR operations including payroll (prepare, approve, configure), sensitive data, recruitment, performance, training and all reports. No user, role or system administration. |
| HR Executive | `HR_EXECUTIVE` | HR officers and payroll executives | Day-to-day HR operations: maintain employee records and documents, adjust attendance and review corrections, give HR-stage leave approval, prepare and submit payroll, run recruitment and training, view HR reports. **Cannot** approve, pay or lock payroll, configure payroll, statutory, leave or attendance rules, maintain salaries, reveal encrypted identifiers, change employment status, manage the organisation or performance cycles, or administer users and roles. |
| Department Manager | `MANAGER` | Line managers, department heads | Employee self-service plus team view, first-stage approvals, team reviews, team reports, interview feedback. |
| Employee | `EMPLOYEE` | All staff | Self-service only. |

System roles cannot be deleted and their keys cannot change. Their permissions can be edited. The system refuses any change that would leave no active user with `role.manage`, and only holders of `role.manage` can grant administrative roles.

**Maker-checker for payroll.** HR Admin holds both `payroll.process` and `payroll.approve`, but the server refuses approval by the person who calculated or submitted the run (setting: *Approver must differ from preparer*). In the demo data the HR Executive (`hr.exec@`) prepares and submits payroll and the HR Admin (`hr.admin@`) approves it, so the two duties are held by different roles as well as different people.

## 3. Permission matrix (default system roles)

Generated from `src/server/auth/permissions.ts`.

| Module | Permission | Description | Super Admin | HR Admin | HR Executive | Manager | Employee |
|---|---|---|:-:|:-:|:-:|:-:|:-:|
| General | `dashboard.view` | View the dashboard | ✓ | ✓ | ✓ | ✓ | ✓ |
| General | `profile.update_self` | Update own permitted personal information | ✓ | ✓ | ✓ | ✓ | ✓ |
| General | `announcement.view` | View company announcements | ✓ | ✓ | ✓ | ✓ | ✓ |
| General | `announcement.manage` | Create, edit and remove announcements | ✓ | ✓ | ✓ |   |   |
| Employees | `employee.view.team` | View employees in own management scope | ✓ | ✓ |   | ✓ |   |
| Employees | `employee.view.all` | View all employee records | ✓ | ✓ | ✓ |   |   |
| Employees | `employee.create` | Create employee records | ✓ | ✓ | ✓ |   |   |
| Employees | `employee.update` | Edit employee records | ✓ | ✓ | ✓ |   |   |
| Employees | `employee.lifecycle` | Manage onboarding, offboarding, separations and status changes | ✓ | ✓ |   |   |   |
| Employees | `employee.sensitive.view` | Reveal IC, passport, bank and tax numbers (audited) |   | ✓ |   |   |   |
| Employees | `employee.documents.manage` | Upload and manage employee documents |   | ✓ | ✓ |   |   |
| Organization | `org.manage` | Manage departments and positions | ✓ | ✓ |   |   |   |
| Attendance | `attendance.clock` | Clock in / clock out and request corrections | ✓ | ✓ | ✓ | ✓ | ✓ |
| Attendance | `attendance.view.team` | View attendance of own team | ✓ | ✓ |   | ✓ |   |
| Attendance | `attendance.view.all` | View company attendance | ✓ | ✓ | ✓ |   |   |
| Attendance | `attendance.manage` | Adjust attendance records (with mandatory reason) |   | ✓ | ✓ |   |   |
| Attendance | `attendance.correction.review.team` | Review attendance corrections for own team | ✓ | ✓ |   | ✓ |   |
| Attendance | `attendance.correction.review.all` | Review any attendance correction |   | ✓ | ✓ |   |   |
| Attendance | `attendance.configure` | Configure shifts, schedules and holidays | ✓ | ✓ |   |   |   |
| Attendance | `overtime.request` | Submit overtime claims | ✓ | ✓ | ✓ | ✓ | ✓ |
| Attendance | `overtime.approve.team` | Approve overtime for own team (manager stage) | ✓ | ✓ |   | ✓ |   |
| Attendance | `overtime.approve.all` | Give final (HR) approval to overtime |   | ✓ |   |   |   |
| Leave | `leave.apply` | Apply for leave and view own balances | ✓ | ✓ | ✓ | ✓ | ✓ |
| Leave | `leave.approve.team` | Approve leave for own team (manager stage) | ✓ | ✓ |   | ✓ |   |
| Leave | `leave.approve.hr` | Give final (HR) approval to leave |   | ✓ | ✓ |   |   |
| Leave | `leave.view.all` | View all leave applications and balances | ✓ | ✓ | ✓ |   |   |
| Leave | `leave.configure` | Configure leave types and policies | ✓ | ✓ |   |   |   |
| Leave | `leave.balance.adjust` | Adjust leave balances and run entitlement |   | ✓ |   |   |   |
| Payroll | `payslip.view.self` | View own payslips | ✓ | ✓ | ✓ | ✓ | ✓ |
| Payroll | `payroll.view` | View payroll runs, salaries and payroll reports |   | ✓ | ✓ |   |   |
| Payroll | `payroll.process` | Open periods, calculate and submit payroll runs |   | ✓ | ✓ |   |   |
| Payroll | `payroll.approve` | Approve, pay, lock and reverse payroll runs |   | ✓ |   |   |   |
| Payroll | `payroll.configure` | Configure salary components and statutory rules |   | ✓ |   |   |   |
| Payroll | `salary.manage` | Maintain employee salary structures |   | ✓ |   |   |   |
| Recruitment | `recruitment.view` | View vacancies and candidates | ✓ | ✓ | ✓ |   |   |
| Recruitment | `recruitment.manage` | Manage vacancies, candidates, interviews and offers |   | ✓ | ✓ |   |   |
| Recruitment | `recruitment.feedback` | Submit interview feedback when on a panel | ✓ | ✓ | ✓ | ✓ |   |
| Performance | `performance.self` | Self-assessment and own goals | ✓ | ✓ | ✓ | ✓ | ✓ |
| Performance | `performance.review.team` | Evaluate own team members | ✓ | ✓ |   | ✓ |   |
| Performance | `performance.manage` | Manage review cycles and view all reviews | ✓ | ✓ |   |   |   |
| Training | `training.self` | Register for training and view own records | ✓ | ✓ | ✓ | ✓ | ✓ |
| Training | `training.view.team` | View team training records | ✓ | ✓ |   | ✓ |   |
| Training | `training.manage` | Manage programmes, enrolments and certificates | ✓ | ✓ | ✓ |   |   |
| Reports | `reports.team` | View team reports | ✓ | ✓ |   | ✓ |   |
| Reports | `reports.hr` | View HR reports and analytics | ✓ | ✓ | ✓ |   |   |
| Reports | `reports.payroll` | View payroll reports (sensitive) |   | ✓ |   |   |   |
| System | `user.manage` | Manage user accounts | ✓ |   |   |   |   |
| System | `role.manage` | Manage roles and permissions | ✓ |   |   |   |   |
| System | `settings.manage` | Manage company and system settings | ✓ |   |   |   |   |
| System | `audit.view` | View audit logs and security events | ✓ |   |   |   |   |


## 4. What each portal shows

| Area | Super Admin | HR Admin | Manager | Employee |
|---|---|---|---|---|
| Dashboard | Company KPIs | Company KPIs, payroll trend | Team KPIs and approvals | Own attendance, leave, payslip, reviews |
| Employees | All (no sensitive reveal) | All, with sensitive reveal | "My Team" | Own profile (My Account) |
| Approvals | — | HR stage (leave, overtime, corrections) | Manager stage for the team | — |
| Payroll | — | Full | — | Own payslips |
| Reports | HR reports | HR and payroll reports | Team reports | — |
| Administration | Users, roles, organisation, settings, audit | Organisation; settings tabs for leave, attendance and payroll | — | — |

## 5. Custom roles

Administrators can create roles (Administration → Roles & Permissions), for example:

- **Payroll Officer**: `payroll.view`, `payroll.process`, `salary.manage`, `reports.payroll`, with a separate **Payroll Approver** holding `payroll.approve`.
- **Auditor**: `audit.view`, `reports.hr`.

Every role change is written to the audit log with the full permission list. Changes apply on each affected user's next request.

## 6. Sensitive operations

| Operation | Permission | Extra controls |
|---|---|---|
| Reveal IC, passport, bank or tax number | `employee.sensitive.view` | Audited per reveal; values masked by default |
| Download employee documents | Owner, `employee.documents.manage`, or team scope for some purposes | Audited per download |
| View another person's payslip | `payroll.view` | Audited; employees see only their own |
| Export payroll reports | `reports.payroll` | Audited with row count |
| Adjust leave balance | `leave.balance.adjust` | Not on one's own balance; reason required |
| HR attendance adjustment | `attendance.manage` | Reason required; original values kept |
| Approve payroll | `payroll.approve` | Not the preparer or submitter |
| Reset a user's password | `user.manage` | Not one's own; sessions revoked; one-time password shown once |
