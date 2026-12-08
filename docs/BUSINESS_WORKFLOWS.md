# Business Workflows — TTR PeopleHub

Every transition below is enforced in a service function inside a database transaction. Each one writes an audit entry and notifies the people concerned in-app. Rejections always require a reason.

## 1. Leave

```mermaid
stateDiagram-v2
  [*] --> PENDING_MANAGER: apply (employee has a manager with a login, flow ≠ HR only)
  [*] --> PENDING_HR: apply (HR-only type, or no manager)
  PENDING_MANAGER --> PENDING_HR: manager approves (flow = Manager then HR)
  PENDING_MANAGER --> APPROVED: manager approves (flow = Manager only)
  PENDING_HR --> APPROVED: HR approves
  PENDING_MANAGER --> REJECTED: manager rejects (reason)
  PENDING_HR --> REJECTED: HR rejects (reason)
  PENDING_MANAGER --> CANCELLED: employee cancels
  PENDING_HR --> CANCELLED: employee cancels
  APPROVED --> CANCELLED: cancel (reason; balance restored; employee only before the start date, HR any time)
```

**Rules**

- **Validation at application:**
  - Leave cannot overlap another pending or approved application. A database exclusion constraint enforces this.
  - It cannot span two calendar years.
  - Half days must be single-date.
  - The type must allow half days, and gender restrictions, minimum notice, the backdating limit, maximum consecutive days and attachment requirements all apply.
- **Day count:** working days only. Rest days come from the employee's schedule and public holidays are excluded, unless the leave type counts them.
- **Balance:** `pending` increases on application. At final approval it moves to `taken`. Rejection or cancellation releases it. Negative balances are refused unless the type allows them.
- **Approvers:**
  - The manager stage needs `leave.approve.team`, and the employee must be in the approver's team scope.
  - The HR stage needs `leave.approve.hr`.
  - Nobody can approve their own leave.
- **Entitlement:** the matching policy is chosen by service months and employment type, prorated in the joining year if configured. Carry-forward is capped by the policy. HR can run the yearly allocation and make audited adjustments.

## 2. Attendance

1. **Clock in** (once per day). The system resolves the day plan in this order: per-date shift assignment, then the weekly schedule, then holiday status. It records the time, work mode and IP address.
2. **Clock out.** The system computes:
   - worked minutes (the shift break is deducted when the span exceeds the configured threshold);
   - late minutes (beyond the grace period);
   - early-leave minutes;
   - overtime (after the shift end and at least the configured minimum; all time worked on rest days and public holidays);
   - status: PRESENT, LATE or HALF_DAY.
3. **Day finalisation** marks absences, and approved leave as ON_LEAVE, for scheduled employees who did not clock in.
4. **Correction request** (employee): proposed times plus a reason go to the manager (team scope) or HR (`attendance.correction.review.all`). On approval the record is recalculated, and the original times are kept on the adjustment record.
5. **HR adjustment** (`attendance.manage`): direct edit with a mandatory reason, also kept as an adjustment record.

## 3. Overtime claims

```mermaid
stateDiagram-v2
  [*] --> PENDING_MANAGER: claim (manager exists, flow ≠ HR only)
  [*] --> PENDING_HR: claim (HR only, or no manager)
  PENDING_MANAGER --> PENDING_HR: manager approves (Manager then HR)
  PENDING_MANAGER --> APPROVED: manager approves (Manager only, or approver also has HR rights)
  PENDING_HR --> APPROVED: HR approves
  PENDING_MANAGER --> REJECTED
  PENDING_HR --> REJECTED
  PENDING_MANAGER --> CANCELLED: employee
  PENDING_HR --> CANCELLED: employee
  APPROVED --> PAID: payroll run marked paid
```

- A claim is allowed only for a day with a completed clock-in and clock-out, and only up to the **unclaimed recorded overtime** for that day.
- The day type (normal, rest day, public holiday) sets the multiplier: 1.5×, 2× or 3× (Employment Act s.60A(3)).
- Approved claims are picked up by the next payroll calculation, attached to the run at approval, and released again if the run is reversed.

## 4. Payroll

```mermaid
stateDiagram-v2
  [*] --> DRAFT: create run (period OPEN)
  DRAFT --> DRAFT: recalculate
  DRAFT --> PENDING_APPROVAL: submit (preparer)
  PENDING_APPROVAL --> DRAFT: return (approver, note required)
  PENDING_APPROVAL --> APPROVED: approve (different person, maker-checker)
  APPROVED --> PAID: mark paid
  PAID --> LOCKED: lock
  APPROVED --> REVERSED: reverse
  PAID --> REVERSED: reverse
  LOCKED --> REVERSED: reverse
```

1. **Set-up:** salary components, effective-dated salary structures per employee, verified statutory rule versions, and YTD opening balances if going live mid-year.
2. **Open the period** (year and month, with start, end and pay dates).
3. **Variable items:** one-off earnings and deductions for the period (bonus, commission, claims, loan recovery).
4. **Create and calculate the run.** For each active employee the system gathers:
   - the salary structure;
   - days employed in the period;
   - approved unpaid leave;
   - absences;
   - approved, unpaid overtime;
   - YTD figures;
   - statutory rule versions effective on the period end date.

   It then runs the engine (see [PAYROLL_CALCULATION.md](PAYROLL_CALCULATION.md)) and stores the result, inputs and an employee snapshot per item. Warnings (proration, unverified rules, negative net) are shown on the run.
5. **Submit**, then **approve** by someone other than the calculator or submitter. Approval publishes payslips and notifies employees.
6. **Mark paid**, then **lock**.
7. **Corrections after approval:** **reverse** the run. This creates a locked REVERSAL run with negated amounts, then the period can be re-run. A run cannot be reversed if a later period has already been finalised; use an adjustment in the current period instead.
8. **Reports:** payroll register, statutory contributions, and annual remuneration (EA and C.P.8D basis). Submission to KWSP, PERKESO and LHDN is done by authorised staff outside the system.

## 5. Recruitment

```mermaid
stateDiagram-v2
  [*] --> APPLIED
  APPLIED --> SCREENING
  SCREENING --> SHORTLISTED
  SHORTLISTED --> INTERVIEW
  INTERVIEW --> OFFERED: offer prepared
  OFFERED --> HIRED: offer accepted + hire
  APPLIED --> REJECTED
  SCREENING --> REJECTED
  SHORTLISTED --> REJECTED
  INTERVIEW --> REJECTED
  OFFERED --> REJECTED
  APPLIED --> WITHDRAWN
```

- Vacancies move through Draft, Open, On hold and Closed or Filled.
- A candidate profile, with an optional PDF or DOCX résumé (encrypted), can apply to several vacancies.
- Every stage change is recorded in the application history.
- Interviews have a panel of users. Panel members receive `recruitment.feedback` access to that application only and submit a rating and recommendation.
- Offers move Draft, Sent, then Accepted, Declined, Withdrawn or Expired.
- **Hire** needs an accepted offer. It creates the employee record (and optionally a login with a one-time password) from the candidate data and offer terms.

## 6. Performance

1. HR creates a **cycle** (Draft), defines criteria, then **activates** it. Reviews are created for in-scope employees.
2. Employees and managers set **goals**, and employees update progress.
3. **Self-assessment** (employee), then **manager review** (scores and comments; manager in scope), giving the status Completed.
4. The employee **acknowledges** the review (status Acknowledged).
5. HR can send **reminders**, which go to people with reviews due within the configured number of days. HR **closes** the cycle.

## 7. Training

- HR creates **programmes** (category, mode, provider, capacity) and **sessions**.
- Employees **self-register**. They are waitlisted when the programme is full. HR can **assign** participants.
- HR marks **session attendance**. Enrolments end as Completed, Failed, No-show or Cancelled.
- **Certificates** (with an optional encrypted file) are attached to completed enrolments.

## 8. Employee lifecycle

1. **Create employee:** HR enters personal, employment, statutory and bank details. Sensitive identifiers are encrypted, and duplicate IC or passport numbers are refused. An onboarding checklist and an optional login are created.
2. **Employment changes:** promotion, transfer, confirmation, salary change and so on are recorded as employment records with effective dates.
3. **Separation:** HR records resignation or termination, then approves it (or rejects it with a note), works through the offboarding checklist, and completes it on the last working day. Completion:
   - sets the employee status (Resigned or Terminated) and exit date;
   - terminates active contracts;
   - reassigns direct reports to the leaver's manager;
   - clears department headship;
   - writes an employment record;
   - **deactivates the login and revokes sessions**.

## 9. Account security

| Flow | Behaviour |
|---|---|
| Sign in | Generic error for wrong email or password. Lockout after 5 failures (15 minutes). Rate limited per email (10 per 15 min) and per IP (30 per 15 min, when `TRUST_PROXY=true`). Demo accounts are refused in production. |
| First sign-in with a temporary password | Forced password change before anything else. |
| Admin password reset | One-time password shown once; account unlocked; all sessions revoked. |
| Self-service reset | Token link (hash stored, 30-minute expiry, single use). Delivered only in development; production needs an email integration (not included). |
| Deactivation | All sessions revoked immediately. |
