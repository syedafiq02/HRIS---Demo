-- Business-rule constraints that Prisma's schema language cannot express.
-- These are a last line of defence; services validate the same rules first.
--
-- SQLite cannot add CHECK constraints to an existing table, so each check is a
-- BEFORE INSERT / BEFORE UPDATE trigger that aborts with "<constraint name>".
-- Like CHECK, a condition that evaluates to NULL passes.
-- Error mapping lives in src/server/action.ts (toSafeMessage).

-- ── employees
CREATE TRIGGER "employees_checks_insert" BEFORE INSERT ON "employees"
BEGIN
  SELECT RAISE(ABORT, 'employees_children_count_chk') WHERE NOT (NEW."children_count" >= 0);
  SELECT RAISE(ABORT, 'employees_zakat_chk') WHERE NOT (NEW."zakat_monthly" >= 0);
  SELECT RAISE(ABORT, 'employees_exit_after_join_chk') WHERE NOT (NEW."exit_date" IS NULL OR NEW."exit_date" >= NEW."join_date");
END;
CREATE TRIGGER "employees_checks_update" BEFORE UPDATE ON "employees"
BEGIN
  SELECT RAISE(ABORT, 'employees_children_count_chk') WHERE NOT (NEW."children_count" >= 0);
  SELECT RAISE(ABORT, 'employees_zakat_chk') WHERE NOT (NEW."zakat_monthly" >= 0);
  SELECT RAISE(ABORT, 'employees_exit_after_join_chk') WHERE NOT (NEW."exit_date" IS NULL OR NEW."exit_date" >= NEW."join_date");
END;

-- ── attendance_records
CREATE TRIGGER "attendance_records_checks_insert" BEFORE INSERT ON "attendance_records"
BEGIN
  SELECT RAISE(ABORT, 'attendance_clock_order_chk') WHERE NOT (NEW."clock_out_at" IS NULL OR NEW."clock_in_at" IS NULL OR NEW."clock_out_at" >= NEW."clock_in_at");
  SELECT RAISE(ABORT, 'attendance_minutes_chk') WHERE NOT (NEW."worked_minutes" >= 0 AND NEW."late_minutes" >= 0 AND NEW."early_leave_minutes" >= 0 AND NEW."overtime_minutes" >= 0 AND NEW."break_minutes" >= 0);
END;
CREATE TRIGGER "attendance_records_checks_update" BEFORE UPDATE ON "attendance_records"
BEGIN
  SELECT RAISE(ABORT, 'attendance_clock_order_chk') WHERE NOT (NEW."clock_out_at" IS NULL OR NEW."clock_in_at" IS NULL OR NEW."clock_out_at" >= NEW."clock_in_at");
  SELECT RAISE(ABORT, 'attendance_minutes_chk') WHERE NOT (NEW."worked_minutes" >= 0 AND NEW."late_minutes" >= 0 AND NEW."early_leave_minutes" >= 0 AND NEW."overtime_minutes" >= 0 AND NEW."break_minutes" >= 0);
END;

-- ── attendance_adjustments
CREATE TRIGGER "attendance_adjustments_checks_insert" BEFORE INSERT ON "attendance_adjustments"
BEGIN
  SELECT RAISE(ABORT, 'attendance_adj_reason_chk') WHERE NOT (length(trim(NEW."reason")) >= 5);
  SELECT RAISE(ABORT, 'attendance_adj_order_chk') WHERE NOT (NEW."requested_clock_out" IS NULL OR NEW."requested_clock_in" IS NULL OR NEW."requested_clock_out" > NEW."requested_clock_in");
END;
CREATE TRIGGER "attendance_adjustments_checks_update" BEFORE UPDATE ON "attendance_adjustments"
BEGIN
  SELECT RAISE(ABORT, 'attendance_adj_reason_chk') WHERE NOT (length(trim(NEW."reason")) >= 5);
  SELECT RAISE(ABORT, 'attendance_adj_order_chk') WHERE NOT (NEW."requested_clock_out" IS NULL OR NEW."requested_clock_in" IS NULL OR NEW."requested_clock_out" > NEW."requested_clock_in");
END;

-- ── overtime_records
CREATE TRIGGER "overtime_records_checks_insert" BEFORE INSERT ON "overtime_records"
BEGIN
  SELECT RAISE(ABORT, 'overtime_minutes_chk') WHERE NOT (NEW."minutes" > 0 AND NEW."minutes" <= 1440);
  SELECT RAISE(ABORT, 'overtime_multiplier_chk') WHERE NOT (NEW."rate_multiplier" > 0);
END;
CREATE TRIGGER "overtime_records_checks_update" BEFORE UPDATE ON "overtime_records"
BEGIN
  SELECT RAISE(ABORT, 'overtime_minutes_chk') WHERE NOT (NEW."minutes" > 0 AND NEW."minutes" <= 1440);
  SELECT RAISE(ABORT, 'overtime_multiplier_chk') WHERE NOT (NEW."rate_multiplier" > 0);
END;

-- ── shifts
CREATE TRIGGER "shifts_checks_insert" BEFORE INSERT ON "shifts"
BEGIN
  SELECT RAISE(ABORT, 'shifts_time_format_chk') WHERE NOT (NEW."start_time" GLOB '[0-2][0-9]:[0-5][0-9]' AND NEW."start_time" <= '23:59' AND NEW."end_time" GLOB '[0-2][0-9]:[0-5][0-9]' AND NEW."end_time" <= '23:59');
  SELECT RAISE(ABORT, 'shifts_minutes_chk') WHERE NOT (NEW."break_minutes" >= 0 AND NEW."grace_minutes" >= 0 AND NEW."half_day_minutes" >= 0);
END;
CREATE TRIGGER "shifts_checks_update" BEFORE UPDATE ON "shifts"
BEGIN
  SELECT RAISE(ABORT, 'shifts_time_format_chk') WHERE NOT (NEW."start_time" GLOB '[0-2][0-9]:[0-5][0-9]' AND NEW."start_time" <= '23:59' AND NEW."end_time" GLOB '[0-2][0-9]:[0-5][0-9]' AND NEW."end_time" <= '23:59');
  SELECT RAISE(ABORT, 'shifts_minutes_chk') WHERE NOT (NEW."break_minutes" >= 0 AND NEW."grace_minutes" >= 0 AND NEW."half_day_minutes" >= 0);
END;

-- ── work_schedule_days
CREATE TRIGGER "work_schedule_days_checks_insert" BEFORE INSERT ON "work_schedule_days"
BEGIN
  SELECT RAISE(ABORT, 'work_schedule_day_chk') WHERE NOT (NEW."day_of_week" BETWEEN 1 AND 7);
END;
CREATE TRIGGER "work_schedule_days_checks_update" BEFORE UPDATE ON "work_schedule_days"
BEGIN
  SELECT RAISE(ABORT, 'work_schedule_day_chk') WHERE NOT (NEW."day_of_week" BETWEEN 1 AND 7);
END;

-- ── leave_requests
CREATE TRIGGER "leave_requests_checks_insert" BEFORE INSERT ON "leave_requests"
BEGIN
  SELECT RAISE(ABORT, 'leave_dates_chk') WHERE NOT (NEW."end_date" >= NEW."start_date");
  SELECT RAISE(ABORT, 'leave_days_chk') WHERE NOT (NEW."days" > 0);
  SELECT RAISE(ABORT, 'leave_half_day_single_date_chk') WHERE NOT (NEW."day_portion" = 'FULL' OR NEW."start_date" = NEW."end_date");
END;
CREATE TRIGGER "leave_requests_checks_update" BEFORE UPDATE ON "leave_requests"
BEGIN
  SELECT RAISE(ABORT, 'leave_dates_chk') WHERE NOT (NEW."end_date" >= NEW."start_date");
  SELECT RAISE(ABORT, 'leave_days_chk') WHERE NOT (NEW."days" > 0);
  SELECT RAISE(ABORT, 'leave_half_day_single_date_chk') WHERE NOT (NEW."day_portion" = 'FULL' OR NEW."start_date" = NEW."end_date");
END;

-- ── leave_balances
CREATE TRIGGER "leave_balances_checks_insert" BEFORE INSERT ON "leave_balances"
BEGIN
  SELECT RAISE(ABORT, 'leave_balance_nonneg_chk') WHERE NOT (NEW."entitled" >= 0 AND NEW."carried_forward" >= 0 AND NEW."taken" >= 0 AND NEW."pending" >= 0);
END;
CREATE TRIGGER "leave_balances_checks_update" BEFORE UPDATE ON "leave_balances"
BEGIN
  SELECT RAISE(ABORT, 'leave_balance_nonneg_chk') WHERE NOT (NEW."entitled" >= 0 AND NEW."carried_forward" >= 0 AND NEW."taken" >= 0 AND NEW."pending" >= 0);
END;

-- ── leave_policies
CREATE TRIGGER "leave_policies_checks_insert" BEFORE INSERT ON "leave_policies"
BEGIN
  SELECT RAISE(ABORT, 'leave_policy_days_chk') WHERE NOT (NEW."entitlement_days" >= 0 AND NEW."carry_forward_max_days" >= 0);
  SELECT RAISE(ABORT, 'leave_policy_service_chk') WHERE NOT (NEW."min_service_months" >= 0 AND (NEW."max_service_months" IS NULL OR NEW."max_service_months" > NEW."min_service_months"));
END;
CREATE TRIGGER "leave_policies_checks_update" BEFORE UPDATE ON "leave_policies"
BEGIN
  SELECT RAISE(ABORT, 'leave_policy_days_chk') WHERE NOT (NEW."entitlement_days" >= 0 AND NEW."carry_forward_max_days" >= 0);
  SELECT RAISE(ABORT, 'leave_policy_service_chk') WHERE NOT (NEW."min_service_months" >= 0 AND (NEW."max_service_months" IS NULL OR NEW."max_service_months" > NEW."min_service_months"));
END;

-- ── payroll_periods
CREATE TRIGGER "payroll_periods_checks_insert" BEFORE INSERT ON "payroll_periods"
BEGIN
  SELECT RAISE(ABORT, 'payroll_period_month_chk') WHERE NOT (NEW."month" BETWEEN 1 AND 12);
  SELECT RAISE(ABORT, 'payroll_period_dates_chk') WHERE NOT (NEW."end_date" >= NEW."start_date");
END;
CREATE TRIGGER "payroll_periods_checks_update" BEFORE UPDATE ON "payroll_periods"
BEGIN
  SELECT RAISE(ABORT, 'payroll_period_month_chk') WHERE NOT (NEW."month" BETWEEN 1 AND 12);
  SELECT RAISE(ABORT, 'payroll_period_dates_chk') WHERE NOT (NEW."end_date" >= NEW."start_date");
END;

-- ── salary_structures
CREATE TRIGGER "salary_structures_checks_insert" BEFORE INSERT ON "salary_structures"
BEGIN
  SELECT RAISE(ABORT, 'salary_basic_nonneg_chk') WHERE NOT (NEW."basic_salary" >= 0);
  SELECT RAISE(ABORT, 'salary_effective_chk') WHERE NOT (NEW."effective_to" IS NULL OR NEW."effective_to" >= NEW."effective_from");
END;
CREATE TRIGGER "salary_structures_checks_update" BEFORE UPDATE ON "salary_structures"
BEGIN
  SELECT RAISE(ABORT, 'salary_basic_nonneg_chk') WHERE NOT (NEW."basic_salary" >= 0);
  SELECT RAISE(ABORT, 'salary_effective_chk') WHERE NOT (NEW."effective_to" IS NULL OR NEW."effective_to" >= NEW."effective_from");
END;

-- ── salary_structure_items
CREATE TRIGGER "salary_structure_items_checks_insert" BEFORE INSERT ON "salary_structure_items"
BEGIN
  SELECT RAISE(ABORT, 'salary_item_amount_chk') WHERE NOT (NEW."amount" >= 0);
END;
CREATE TRIGGER "salary_structure_items_checks_update" BEFORE UPDATE ON "salary_structure_items"
BEGIN
  SELECT RAISE(ABORT, 'salary_item_amount_chk') WHERE NOT (NEW."amount" >= 0);
END;

-- ── payroll_variable_items
CREATE TRIGGER "payroll_variable_items_checks_insert" BEFORE INSERT ON "payroll_variable_items"
BEGIN
  SELECT RAISE(ABORT, 'payroll_variable_amount_chk') WHERE NOT (NEW."amount" > 0);
END;
CREATE TRIGGER "payroll_variable_items_checks_update" BEFORE UPDATE ON "payroll_variable_items"
BEGIN
  SELECT RAISE(ABORT, 'payroll_variable_amount_chk') WHERE NOT (NEW."amount" > 0);
END;

-- ── statutory_rule_versions
CREATE TRIGGER "statutory_rule_versions_checks_insert" BEFORE INSERT ON "statutory_rule_versions"
BEGIN
  SELECT RAISE(ABORT, 'statutory_effective_chk') WHERE NOT (NEW."effective_to" IS NULL OR NEW."effective_to" >= NEW."effective_from");
END;
CREATE TRIGGER "statutory_rule_versions_checks_update" BEFORE UPDATE ON "statutory_rule_versions"
BEGIN
  SELECT RAISE(ABORT, 'statutory_effective_chk') WHERE NOT (NEW."effective_to" IS NULL OR NEW."effective_to" >= NEW."effective_from");
END;

-- ── payroll_ytd_openings
CREATE TRIGGER "payroll_ytd_openings_checks_insert" BEFORE INSERT ON "payroll_ytd_openings"
BEGIN
  SELECT RAISE(ABORT, 'ytd_opening_month_chk') WHERE NOT (NEW."through_month" BETWEEN 1 AND 12);
  SELECT RAISE(ABORT, 'ytd_opening_amounts_chk') WHERE NOT (NEW."normal_remuneration" >= 0 AND NEW."additional_remuneration" >= 0 AND NEW."epf_employee" >= 0 AND NEW."pcb" >= 0 AND NEW."zakat" >= 0);
END;
CREATE TRIGGER "payroll_ytd_openings_checks_update" BEFORE UPDATE ON "payroll_ytd_openings"
BEGIN
  SELECT RAISE(ABORT, 'ytd_opening_month_chk') WHERE NOT (NEW."through_month" BETWEEN 1 AND 12);
  SELECT RAISE(ABORT, 'ytd_opening_amounts_chk') WHERE NOT (NEW."normal_remuneration" >= 0 AND NEW."additional_remuneration" >= 0 AND NEW."epf_employee" >= 0 AND NEW."pcb" >= 0 AND NEW."zakat" >= 0);
END;

-- ── job_vacancies
CREATE TRIGGER "job_vacancies_checks_insert" BEFORE INSERT ON "job_vacancies"
BEGIN
  SELECT RAISE(ABORT, 'vacancy_openings_chk') WHERE NOT (NEW."openings" >= 1);
  SELECT RAISE(ABORT, 'vacancy_salary_range_chk') WHERE NOT (NEW."salary_min" IS NULL OR NEW."salary_max" IS NULL OR NEW."salary_max" >= NEW."salary_min");
END;
CREATE TRIGGER "job_vacancies_checks_update" BEFORE UPDATE ON "job_vacancies"
BEGIN
  SELECT RAISE(ABORT, 'vacancy_openings_chk') WHERE NOT (NEW."openings" >= 1);
  SELECT RAISE(ABORT, 'vacancy_salary_range_chk') WHERE NOT (NEW."salary_min" IS NULL OR NEW."salary_max" IS NULL OR NEW."salary_max" >= NEW."salary_min");
END;

-- ── applications
CREATE TRIGGER "applications_checks_insert" BEFORE INSERT ON "applications"
BEGIN
  SELECT RAISE(ABORT, 'application_rating_chk') WHERE NOT (NEW."rating" IS NULL OR NEW."rating" BETWEEN 1 AND 5);
END;
CREATE TRIGGER "applications_checks_update" BEFORE UPDATE ON "applications"
BEGIN
  SELECT RAISE(ABORT, 'application_rating_chk') WHERE NOT (NEW."rating" IS NULL OR NEW."rating" BETWEEN 1 AND 5);
END;

-- ── interview_feedback
CREATE TRIGGER "interview_feedback_checks_insert" BEFORE INSERT ON "interview_feedback"
BEGIN
  SELECT RAISE(ABORT, 'feedback_rating_chk') WHERE NOT (NEW."rating" BETWEEN 1 AND 5);
END;
CREATE TRIGGER "interview_feedback_checks_update" BEFORE UPDATE ON "interview_feedback"
BEGIN
  SELECT RAISE(ABORT, 'feedback_rating_chk') WHERE NOT (NEW."rating" BETWEEN 1 AND 5);
END;

-- ── performance_goals
CREATE TRIGGER "performance_goals_checks_insert" BEFORE INSERT ON "performance_goals"
BEGIN
  SELECT RAISE(ABORT, 'goal_weight_chk') WHERE NOT (NEW."weight" BETWEEN 0 AND 100);
  SELECT RAISE(ABORT, 'goal_progress_chk') WHERE NOT (NEW."progress" BETWEEN 0 AND 100);
END;
CREATE TRIGGER "performance_goals_checks_update" BEFORE UPDATE ON "performance_goals"
BEGIN
  SELECT RAISE(ABORT, 'goal_weight_chk') WHERE NOT (NEW."weight" BETWEEN 0 AND 100);
  SELECT RAISE(ABORT, 'goal_progress_chk') WHERE NOT (NEW."progress" BETWEEN 0 AND 100);
END;

-- ── performance_scores
CREATE TRIGGER "performance_scores_checks_insert" BEFORE INSERT ON "performance_scores"
BEGIN
  SELECT RAISE(ABORT, 'score_range_chk') WHERE NOT ((NEW."self_score" IS NULL OR NEW."self_score" BETWEEN 1 AND 5) AND (NEW."manager_score" IS NULL OR NEW."manager_score" BETWEEN 1 AND 5));
  SELECT RAISE(ABORT, 'score_weight_chk') WHERE NOT (NEW."weight" BETWEEN 0 AND 100);
END;
CREATE TRIGGER "performance_scores_checks_update" BEFORE UPDATE ON "performance_scores"
BEGIN
  SELECT RAISE(ABORT, 'score_range_chk') WHERE NOT ((NEW."self_score" IS NULL OR NEW."self_score" BETWEEN 1 AND 5) AND (NEW."manager_score" IS NULL OR NEW."manager_score" BETWEEN 1 AND 5));
  SELECT RAISE(ABORT, 'score_weight_chk') WHERE NOT (NEW."weight" BETWEEN 0 AND 100);
END;

-- ── performance_cycles
CREATE TRIGGER "performance_cycles_checks_insert" BEFORE INSERT ON "performance_cycles"
BEGIN
  SELECT RAISE(ABORT, 'cycle_dates_chk') WHERE NOT (NEW."end_date" > NEW."start_date");
END;
CREATE TRIGGER "performance_cycles_checks_update" BEFORE UPDATE ON "performance_cycles"
BEGIN
  SELECT RAISE(ABORT, 'cycle_dates_chk') WHERE NOT (NEW."end_date" > NEW."start_date");
END;

-- ── training_programmes
CREATE TRIGGER "training_programmes_checks_insert" BEFORE INSERT ON "training_programmes"
BEGIN
  SELECT RAISE(ABORT, 'training_dates_chk') WHERE NOT (NEW."end_date" >= NEW."start_date");
  SELECT RAISE(ABORT, 'training_capacity_chk') WHERE NOT (NEW."capacity" >= 1);
END;
CREATE TRIGGER "training_programmes_checks_update" BEFORE UPDATE ON "training_programmes"
BEGIN
  SELECT RAISE(ABORT, 'training_dates_chk') WHERE NOT (NEW."end_date" >= NEW."start_date");
  SELECT RAISE(ABORT, 'training_capacity_chk') WHERE NOT (NEW."capacity" >= 1);
END;

-- ── training_enrollments
CREATE TRIGGER "training_enrollments_checks_insert" BEFORE INSERT ON "training_enrollments"
BEGIN
  SELECT RAISE(ABORT, 'enrollment_score_chk') WHERE NOT (NEW."score" IS NULL OR NEW."score" BETWEEN 0 AND 100);
END;
CREATE TRIGGER "training_enrollments_checks_update" BEFORE UPDATE ON "training_enrollments"
BEGIN
  SELECT RAISE(ABORT, 'enrollment_score_chk') WHERE NOT (NEW."score" IS NULL OR NEW."score" BETWEEN 0 AND 100);
END;

-- ── employee_skills
CREATE TRIGGER "employee_skills_checks_insert" BEFORE INSERT ON "employee_skills"
BEGIN
  SELECT RAISE(ABORT, 'skill_level_chk') WHERE NOT (NEW."level" BETWEEN 1 AND 5);
END;
CREATE TRIGGER "employee_skills_checks_update" BEFORE UPDATE ON "employee_skills"
BEGIN
  SELECT RAISE(ABORT, 'skill_level_chk') WHERE NOT (NEW."level" BETWEEN 1 AND 5);
END;

-- ── Partial unique indexes ─────────────────────────────────
-- Only one pending correction per employee per day
CREATE UNIQUE INDEX "attendance_adj_one_pending_idx" ON "attendance_adjustments" ("employee_id", "work_date") WHERE "status" = 'PENDING';

-- At most one live (non-reversed) REGULAR run per payroll period.
CREATE UNIQUE INDEX "payroll_one_regular_run_idx" ON "payroll_runs" ("period_id") WHERE "type" = 'REGULAR' AND "status" <> 'REVERSED';

-- ── No overlapping active leave ────────────────────────────
-- No two active (pending or approved) leave requests of the same employee may
-- overlap (date ranges are inclusive). Postgres used an exclusion constraint.
CREATE TRIGGER "leave_no_overlap_insert" BEFORE INSERT ON "leave_requests"
WHEN NEW."status" IN ('PENDING_MANAGER', 'PENDING_HR', 'APPROVED')
BEGIN
  SELECT RAISE(ABORT, 'leave_no_overlap_excl')
  WHERE EXISTS (
    SELECT 1 FROM "leave_requests" l
    WHERE l."employee_id" = NEW."employee_id"
      AND l."id" <> NEW."id"
      AND l."status" IN ('PENDING_MANAGER', 'PENDING_HR', 'APPROVED')
      AND l."start_date" <= NEW."end_date"
      AND l."end_date" >= NEW."start_date"
  );
END;
CREATE TRIGGER "leave_no_overlap_update" BEFORE UPDATE ON "leave_requests"
WHEN NEW."status" IN ('PENDING_MANAGER', 'PENDING_HR', 'APPROVED')
BEGIN
  SELECT RAISE(ABORT, 'leave_no_overlap_excl')
  WHERE EXISTS (
    SELECT 1 FROM "leave_requests" l
    WHERE l."employee_id" = NEW."employee_id"
      AND l."id" <> NEW."id"
      AND l."status" IN ('PENDING_MANAGER', 'PENDING_HR', 'APPROVED')
      AND l."start_date" <= NEW."end_date"
      AND l."end_date" >= NEW."start_date"
  );
END;

-- ── Audit log is append-only ───────────────────────────────
CREATE TRIGGER "audit_logs_no_update" BEFORE UPDATE ON "audit_logs"
BEGIN
  SELECT RAISE(ABORT, 'audit_logs is append-only');
END;
CREATE TRIGGER "audit_logs_no_delete" BEFORE DELETE ON "audit_logs"
BEGIN
  SELECT RAISE(ABORT, 'audit_logs is append-only');
END;
