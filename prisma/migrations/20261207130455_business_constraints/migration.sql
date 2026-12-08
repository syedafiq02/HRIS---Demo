-- Business-rule constraints that Prisma's schema language cannot express.
-- These are a last line of defence; services validate the same rules first.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ── Employees ──────────────────────────────────────────────
ALTER TABLE "employees"
  ADD CONSTRAINT "employees_children_count_chk" CHECK ("children_count" >= 0),
  ADD CONSTRAINT "employees_zakat_chk" CHECK ("zakat_monthly" >= 0),
  ADD CONSTRAINT "employees_exit_after_join_chk" CHECK ("exit_date" IS NULL OR "exit_date" >= "join_date");

-- ── Attendance ─────────────────────────────────────────────
ALTER TABLE "attendance_records"
  ADD CONSTRAINT "attendance_clock_order_chk" CHECK ("clock_out_at" IS NULL OR "clock_in_at" IS NULL OR "clock_out_at" >= "clock_in_at"),
  ADD CONSTRAINT "attendance_minutes_chk" CHECK ("worked_minutes" >= 0 AND "late_minutes" >= 0 AND "early_leave_minutes" >= 0 AND "overtime_minutes" >= 0 AND "break_minutes" >= 0);

ALTER TABLE "attendance_adjustments"
  ADD CONSTRAINT "attendance_adj_reason_chk" CHECK (length(trim("reason")) >= 5),
  ADD CONSTRAINT "attendance_adj_order_chk" CHECK ("requested_clock_out" IS NULL OR "requested_clock_in" IS NULL OR "requested_clock_out" > "requested_clock_in");

-- Only one pending correction per employee per day
CREATE UNIQUE INDEX "attendance_adj_one_pending_idx" ON "attendance_adjustments" ("employee_id", "work_date") WHERE "status" = 'PENDING';

ALTER TABLE "overtime_records"
  ADD CONSTRAINT "overtime_minutes_chk" CHECK ("minutes" > 0 AND "minutes" <= 1440),
  ADD CONSTRAINT "overtime_multiplier_chk" CHECK ("rate_multiplier" > 0);

ALTER TABLE "shifts"
  ADD CONSTRAINT "shifts_time_format_chk" CHECK ("start_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "end_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  ADD CONSTRAINT "shifts_minutes_chk" CHECK ("break_minutes" >= 0 AND "grace_minutes" >= 0 AND "half_day_minutes" >= 0);

ALTER TABLE "work_schedule_days"
  ADD CONSTRAINT "work_schedule_day_chk" CHECK ("day_of_week" BETWEEN 1 AND 7);

-- ── Leave ──────────────────────────────────────────────────
ALTER TABLE "leave_requests"
  ADD CONSTRAINT "leave_dates_chk" CHECK ("end_date" >= "start_date"),
  ADD CONSTRAINT "leave_days_chk" CHECK ("days" > 0),
  ADD CONSTRAINT "leave_half_day_single_date_chk" CHECK ("day_portion" = 'FULL' OR "start_date" = "end_date");

-- No two active (pending or approved) leave requests of the same employee may overlap.
ALTER TABLE "leave_requests"
  ADD CONSTRAINT "leave_no_overlap_excl" EXCLUDE USING gist (
    "employee_id" WITH =,
    daterange("start_date", "end_date", '[]') WITH &&
  ) WHERE ("status" IN ('PENDING_MANAGER', 'PENDING_HR', 'APPROVED'));

ALTER TABLE "leave_balances"
  ADD CONSTRAINT "leave_balance_nonneg_chk" CHECK ("entitled" >= 0 AND "carried_forward" >= 0 AND "taken" >= 0 AND "pending" >= 0);

ALTER TABLE "leave_policies"
  ADD CONSTRAINT "leave_policy_days_chk" CHECK ("entitlement_days" >= 0 AND "carry_forward_max_days" >= 0),
  ADD CONSTRAINT "leave_policy_service_chk" CHECK ("min_service_months" >= 0 AND ("max_service_months" IS NULL OR "max_service_months" > "min_service_months"));

-- ── Payroll ────────────────────────────────────────────────
ALTER TABLE "payroll_periods"
  ADD CONSTRAINT "payroll_period_month_chk" CHECK ("month" BETWEEN 1 AND 12),
  ADD CONSTRAINT "payroll_period_dates_chk" CHECK ("end_date" >= "start_date");

-- At most one live (non-reversed) REGULAR run per payroll period.
CREATE UNIQUE INDEX "payroll_one_regular_run_idx" ON "payroll_runs" ("period_id") WHERE "type" = 'REGULAR' AND "status" <> 'REVERSED';

ALTER TABLE "salary_structures"
  ADD CONSTRAINT "salary_basic_nonneg_chk" CHECK ("basic_salary" >= 0),
  ADD CONSTRAINT "salary_effective_chk" CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from");

ALTER TABLE "salary_structure_items"
  ADD CONSTRAINT "salary_item_amount_chk" CHECK ("amount" >= 0);

ALTER TABLE "payroll_variable_items"
  ADD CONSTRAINT "payroll_variable_amount_chk" CHECK ("amount" > 0);

ALTER TABLE "statutory_rule_versions"
  ADD CONSTRAINT "statutory_effective_chk" CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from");

-- ── Recruitment / Performance / Training ───────────────────
ALTER TABLE "job_vacancies"
  ADD CONSTRAINT "vacancy_openings_chk" CHECK ("openings" >= 1),
  ADD CONSTRAINT "vacancy_salary_range_chk" CHECK ("salary_min" IS NULL OR "salary_max" IS NULL OR "salary_max" >= "salary_min");

ALTER TABLE "applications"
  ADD CONSTRAINT "application_rating_chk" CHECK ("rating" IS NULL OR "rating" BETWEEN 1 AND 5);

ALTER TABLE "interview_feedback"
  ADD CONSTRAINT "feedback_rating_chk" CHECK ("rating" BETWEEN 1 AND 5);

ALTER TABLE "performance_goals"
  ADD CONSTRAINT "goal_weight_chk" CHECK ("weight" BETWEEN 0 AND 100),
  ADD CONSTRAINT "goal_progress_chk" CHECK ("progress" BETWEEN 0 AND 100);

ALTER TABLE "performance_scores"
  ADD CONSTRAINT "score_range_chk" CHECK (("self_score" IS NULL OR "self_score" BETWEEN 1 AND 5) AND ("manager_score" IS NULL OR "manager_score" BETWEEN 1 AND 5)),
  ADD CONSTRAINT "score_weight_chk" CHECK ("weight" BETWEEN 0 AND 100);

ALTER TABLE "performance_cycles"
  ADD CONSTRAINT "cycle_dates_chk" CHECK ("end_date" > "start_date");

ALTER TABLE "training_programmes"
  ADD CONSTRAINT "training_dates_chk" CHECK ("end_date" >= "start_date"),
  ADD CONSTRAINT "training_capacity_chk" CHECK ("capacity" >= 1);

ALTER TABLE "training_enrollments"
  ADD CONSTRAINT "enrollment_score_chk" CHECK ("score" IS NULL OR "score" BETWEEN 0 AND 100);

ALTER TABLE "employee_skills"
  ADD CONSTRAINT "skill_level_chk" CHECK ("level" BETWEEN 1 AND 5);

-- ── Audit log is append-only ───────────────────────────────
CREATE OR REPLACE FUNCTION audit_logs_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_logs_no_update
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable();
