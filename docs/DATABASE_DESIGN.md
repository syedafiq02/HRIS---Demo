# Database Design — TTR PeopleHub

PostgreSQL 15+ with Prisma 7. Source of truth: [`prisma/schema.prisma`](../prisma/schema.prisma) (70 models, 47 enums) and [`prisma/migrations`](../prisma/migrations).

## 1. Conventions

| Convention | Detail |
|---|---|
| Keys | UUID primary keys (`@db.Uuid`); natural business codes (employee no., payslip no.) are separate unique columns. |
| Naming | Prisma models in PascalCase map to snake_case tables and columns (`@@map`, `@map`). |
| Money | `Decimal(12,2)` in the database; integer **sen** in application arithmetic. |
| Dates | Business dates use `@db.Date` (Malaysia calendar day); instants are `timestamptz` in UTC. |
| Soft delete | `deletedAt` on users and employees; HR records are never hard-deleted. |
| Sensitive identifiers | `*Enc` (AES-256-GCM ciphertext), `*Last4` (masked display) and, where uniqueness matters, `*Hash` (HMAC-SHA-256 blind index). |
| Audit | `audit_logs` is append-only (trigger rejects UPDATE and DELETE). |
| Migrations | Additive only in shared environments; never `migrate reset` against data you need. |

## 2. Entity-relationship diagrams

The schema is shown by domain. Attribute lists are abbreviated to keys and the most important columns.

### 2.1 Identity, access and organisation

```mermaid
erDiagram
  User ||--o{ UserRole : has
  Role ||--o{ UserRole : grants
  Role ||--o{ RolePermission : bundles
  Permission ||--o{ RolePermission : in
  User ||--o{ Session : "signs in"
  User ||--o{ PasswordResetToken : requests
  User ||--o{ Notification : receives
  User ||--o{ AuditLog : "acts in"
  User |o--o| Employee : "linked to"
  Department ||--o{ Department : parent
  Department ||--o{ Position : has
  Department ||--o{ Employee : employs
  Employee |o--o| Department : heads
  Position ||--o{ Employee : holds
  Employee ||--o{ Employee : manages
  WorkSchedule ||--o{ Employee : assigned

  User { uuid id PK; string email UK; string passwordHash; bool isActive; bool isDemo; int failedLoginCount; timestamptz lockedUntil; uuid employeeId FK }
  Role { uuid id PK; string key UK; string name; bool isSystem }
  Permission { uuid id PK; string key UK; string module }
  Session { uuid id PK; string tokenHash UK; timestamptz expiresAt; timestamptz lastSeenAt; timestamptz revokedAt }
  Employee { uuid id PK; string employeeNo UK; string workEmail; uuid departmentId FK; uuid positionId FK; uuid managerId FK; enum status; date joinDate; string icNumberEnc; string icNumberHash; string icNumberLast4 }
  Department { uuid id PK; string code UK; uuid parentId FK; uuid headId FK }
```

### 2.2 Employee records and lifecycle

```mermaid
erDiagram
  Employee ||--o{ EmploymentRecord : history
  Employee ||--o{ EmployeeContract : contracts
  Employee ||--o{ EmployeeDocument : documents
  EmployeeDocument }o--|| FileMetadata : file
  EmployeeContract |o--o| EmployeeDocument : signed
  Employee ||--o{ EmployeeBankAccount : banks
  Employee ||--o{ EmployeeEmergencyContact : contacts
  Employee ||--o{ Separation : separations
  Employee ||--o{ ChecklistTask : "on/offboarding"
  Employee ||--o{ EmployeeSkill : skills

  EmploymentRecord { uuid id PK; enum changeType; date effectiveDate; string departmentName; string positionTitle; enum status; string remarks }
  EmployeeBankAccount { uuid id PK; string bankName; string accountNoEnc; string accountLast4; bool isPrimary }
  FileMetadata { uuid id PK; string storageKey; string mimeType; int sizeBytes; string sha256; bool encrypted; enum purpose }
  Separation { uuid id PK; enum type; enum status; date lastWorkingDate }
```

### 2.3 Attendance and leave

```mermaid
erDiagram
  Shift ||--o{ WorkScheduleDay : "used on"
  WorkSchedule ||--o{ WorkScheduleDay : "7 days"
  Shift ||--o{ ShiftAssignment : overrides
  Employee ||--o{ ShiftAssignment : "per date"
  Employee ||--o{ AttendanceRecord : clocks
  Shift ||--o{ AttendanceRecord : planned
  AttendanceRecord ||--o{ AttendanceAdjustment : corrections
  AttendanceRecord ||--o{ OvertimeRecord : basis
  Employee ||--o{ OvertimeRecord : claims
  PayrollRun |o--o{ OvertimeRecord : "paid in"
  LeaveType ||--o{ LeavePolicy : entitlement
  LeaveType ||--o{ LeaveBalance : per-year
  Employee ||--o{ LeaveBalance : holds
  Employee ||--o{ LeaveRequest : applies
  LeaveRequest ||--o{ LeaveApproval : stages
  LeaveRequest ||--o{ LeaveTransaction : ledger
  LeaveRequest |o--o| FileMetadata : attachment

  AttendanceRecord { uuid id PK; uuid employeeId FK; date workDate; timestamptz clockInAt; timestamptz clockOutAt; int workedMinutes; int lateMinutes; int overtimeMinutes; enum status }
  OvertimeRecord { uuid id PK; date workDate; int minutes; decimal rateMultiplier; enum dayType; enum status }
  LeaveRequest { uuid id PK; date startDate; date endDate; enum dayPortion; decimal days; enum status }
  LeaveBalance { uuid id PK; int year; decimal entitled; decimal carriedForward; decimal adjusted; decimal taken; decimal pending }
  Holiday { uuid id PK; date date; string name; enum type }
```

### 2.4 Payroll

```mermaid
erDiagram
  SalaryComponent ||--o{ SalaryStructureItem : "used in"
  Employee ||--o{ SalaryStructure : "effective-dated"
  SalaryStructure ||--o{ SalaryStructureItem : items
  PayrollPeriod ||--o{ PayrollRun : runs
  PayrollPeriod ||--o{ PayrollVariableItem : "one-off items"
  SalaryComponent ||--o{ PayrollVariableItem : type
  PayrollRun |o--o| PayrollRun : "reverses"
  PayrollRun ||--o{ PayrollItem : "per employee"
  Employee ||--o{ PayrollItem : paid
  PayrollItem ||--o{ PayrollEarning : earnings
  PayrollItem ||--o{ PayrollDeduction : deductions
  PayrollDeduction }o--o| StatutoryRuleVersion : "calculated by"
  StatutoryRule ||--o{ StatutoryRuleVersion : versions
  PayrollItem ||--o| Payslip : publishes
  Employee ||--o{ PayrollYtdOpening : "pre-go-live YTD"

  PayrollRun { uuid id PK; int runNumber; enum type; enum status; uuid reversalOfId FK; uuid calculatedById; uuid submittedById; uuid approvedById }
  PayrollItem { uuid id PK; decimal grossEarnings; decimal totalDeductions; decimal netPay; decimal pcb; json snapshot; json calculation }
  StatutoryRuleVersion { uuid id PK; string version; date effectiveFrom; date effectiveTo; json parameters; bool isVerified }
  Payslip { uuid id PK; string payslipNo UK; timestamptz publishedAt; timestamptz firstViewedAt }
```

### 2.5 Talent: recruitment, performance, training

```mermaid
erDiagram
  Department ||--o{ JobVacancy : opens
  Position ||--o{ JobVacancy : for
  JobVacancy ||--o{ Application : receives
  Candidate ||--o{ Application : submits
  Candidate |o--o| FileMetadata : resume
  Application ||--o{ ApplicationEvent : history
  Application ||--o{ Interview : schedules
  Interview ||--o{ InterviewInterviewer : panel
  Interview ||--o{ InterviewFeedback : feedback
  Application ||--o{ JobOffer : offers
  Application |o--o| Employee : "hired as"
  PerformanceCycle ||--o{ PerformanceGoal : goals
  PerformanceCycle ||--o{ PerformanceReview : reviews
  Employee ||--o{ PerformanceReview : reviewed
  PerformanceReview ||--o{ PerformanceScore : scores
  PerformanceGoal ||--o{ PerformanceScore : scored
  TrainingCategory ||--o{ TrainingProgramme : groups
  TrainingProgramme ||--o{ TrainingSession : sessions
  TrainingProgramme ||--o{ TrainingEnrollment : enrolments
  Employee ||--o{ TrainingEnrollment : attends
  TrainingEnrollment ||--o{ TrainingAttendance : "per session"
  TrainingEnrollment ||--o{ TrainingCertificate : certificates
```

### 2.6 Platform

`Company` (single row), `SystemSetting` (key → JSON, validated by Zod schemas in `settings.ts`), `Announcement` (optional department), `Notification` (per user), `AuditLog` (append-only), `RateLimitBucket` (login and reset throttling), `FileMetadata`.

## 3. Integrity rules in the database

Defined in `prisma/migrations/*_business_constraints` and `*_ytd_opening_constraints`:

| Area | Constraint |
|---|---|
| Employees | Non-negative children count and zakat; exit date ≥ join date. |
| Attendance | Clock-out after clock-in; non-negative minutes; adjustment reason ≥ 5 characters. |
| Overtime | 0 < minutes ≤ 1440; positive multiplier. |
| Shifts | `HH:mm` format; non-negative break and grace minutes; day of week 1–7. |
| Leave | End ≥ start; days > 0; half days are single-date; **no overlapping pending or approved leave per employee** (`EXCLUDE USING gist`); non-negative balances; valid policy ranges. |
| Payroll | Month 1–12; period end ≥ start; non-negative salary and items; positive variable items; valid statutory effective ranges; YTD opening constraints. |
| Recruitment | Openings ≥ 1; salary range ordered; ratings 1–5. |
| Audit | `audit_logs_no_update` trigger rejects UPDATE and DELETE. |

## 4. Encryption at rest (application level)

| Data | Storage |
|---|---|
| IC number, passport number | `*Enc` + `*Last4` + `*Hash` (duplicate detection without decryption) |
| Income tax number | `taxNumberEnc` + `taxNumberLast4` |
| Bank account number | `accountNoEnc` + `accountLast4` |
| Uploaded files | AES-256-GCM encrypted blobs on disk; metadata in `file_metadata` |
| Session and reset tokens | SHA-256 hashes only |
| Passwords | bcrypt (cost 12) |

Payroll snapshots store only masked identifiers (last 4 digits).

## 5. Indexing highlights

- `audit_logs` (entity, actor, created_at, category + created_at).
- `attendance_records` unique (employee, work_date); `shift_assignments` unique (employee, work_date).
- `leave_balances` unique (employee, leave type, year).
- `holidays` unique (date, name) and indexed by date.
- `sessions.token_hash` unique.

## 6. Data lifecycle

- Payroll items, payslips and audit logs are immutable once a run is approved. Corrections use a **reversal run**.
- Separated employees remain in the database (status changes); their logins are deactivated and sessions revoked.
- Retention periods are a policy decision for the company. See [SECURITY_AND_PRIVACY.md](SECURITY_AND_PRIVACY.md#pdpa).
