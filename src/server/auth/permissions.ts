/**
 * Granular permission catalogue. Authorization checks use these keys — never role names.
 * Roles are just named bundles of permissions and can be edited by a Super Administrator.
 *
 * Scope suffixes:
 *   .self  — the signed-in user's own records
 *   .team  — employees in the user's management scope (direct reports + departments they head)
 *   .all   — every employee in the company
 */
export const PERMISSIONS = {
  // Dashboard & self-service
  "dashboard.view": { module: "General", description: "View the dashboard" },
  "profile.update_self": { module: "General", description: "Update own permitted personal information" },
  "announcement.view": { module: "General", description: "View company announcements" },
  "announcement.manage": { module: "General", description: "Create, edit and remove announcements" },

  // Employees
  "employee.view.team": { module: "Employees", description: "View employees in own management scope" },
  "employee.view.all": { module: "Employees", description: "View all employee records" },
  "employee.create": { module: "Employees", description: "Create employee records" },
  "employee.update": { module: "Employees", description: "Edit employee records" },
  "employee.lifecycle": { module: "Employees", description: "Manage onboarding, offboarding, separations and status changes" },
  "employee.sensitive.view": { module: "Employees", description: "Reveal IC, passport, bank and tax numbers (audited)" },
  "employee.documents.manage": { module: "Employees", description: "Upload and manage employee documents" },

  // Organization
  "org.manage": { module: "Organization", description: "Manage departments and positions" },

  // Attendance
  "attendance.clock": { module: "Attendance", description: "Clock in / clock out and request corrections" },
  "attendance.view.team": { module: "Attendance", description: "View attendance of own team" },
  "attendance.view.all": { module: "Attendance", description: "View company attendance" },
  "attendance.manage": { module: "Attendance", description: "Adjust attendance records (with mandatory reason)" },
  "attendance.correction.review.team": { module: "Attendance", description: "Review attendance corrections for own team" },
  "attendance.correction.review.all": { module: "Attendance", description: "Review any attendance correction" },
  "attendance.configure": { module: "Attendance", description: "Configure shifts, schedules and holidays" },
  "overtime.request": { module: "Attendance", description: "Submit overtime claims" },
  "overtime.approve.team": { module: "Attendance", description: "Approve overtime for own team (manager stage)" },
  "overtime.approve.all": { module: "Attendance", description: "Give final (HR) approval to overtime" },

  // Leave
  "leave.apply": { module: "Leave", description: "Apply for leave and view own balances" },
  "leave.approve.team": { module: "Leave", description: "Approve leave for own team (manager stage)" },
  "leave.approve.hr": { module: "Leave", description: "Give final (HR) approval to leave" },
  "leave.view.all": { module: "Leave", description: "View all leave applications and balances" },
  "leave.configure": { module: "Leave", description: "Configure leave types and policies" },
  "leave.balance.adjust": { module: "Leave", description: "Adjust leave balances and run entitlement" },

  // Payroll
  "payslip.view.self": { module: "Payroll", description: "View own payslips" },
  "payroll.view": { module: "Payroll", description: "View payroll runs, salaries and payroll reports" },
  "payroll.process": { module: "Payroll", description: "Open periods, calculate and submit payroll runs" },
  "payroll.approve": { module: "Payroll", description: "Approve, pay, lock and reverse payroll runs" },
  "payroll.configure": { module: "Payroll", description: "Configure salary components and statutory rules" },
  "salary.manage": { module: "Payroll", description: "Maintain employee salary structures" },

  // Recruitment
  "recruitment.view": { module: "Recruitment", description: "View vacancies and candidates" },
  "recruitment.manage": { module: "Recruitment", description: "Manage vacancies, candidates, interviews and offers" },
  "recruitment.feedback": { module: "Recruitment", description: "Submit interview feedback when on a panel" },

  // Performance
  "performance.self": { module: "Performance", description: "Self-assessment and own goals" },
  "performance.review.team": { module: "Performance", description: "Evaluate own team members" },
  "performance.manage": { module: "Performance", description: "Manage review cycles and view all reviews" },

  // Training
  "training.self": { module: "Training", description: "Register for training and view own records" },
  "training.view.team": { module: "Training", description: "View team training records" },
  "training.manage": { module: "Training", description: "Manage programmes, enrolments and certificates" },

  // Reports
  "reports.team": { module: "Reports", description: "View team reports" },
  "reports.hr": { module: "Reports", description: "View HR reports and analytics" },
  "reports.payroll": { module: "Reports", description: "View payroll reports (sensitive)" },

  // System administration
  "user.manage": { module: "System", description: "Manage user accounts" },
  "role.manage": { module: "System", description: "Manage roles and permissions" },
  "settings.manage": { module: "System", description: "Manage company and system settings" },
  "audit.view": { module: "System", description: "View audit logs and security events" },
} as const satisfies Record<string, { module: string; description: string }>;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

const EMPLOYEE: Permission[] = [
  "dashboard.view",
  "profile.update_self",
  "announcement.view",
  "attendance.clock",
  "overtime.request",
  "leave.apply",
  "payslip.view.self",
  "performance.self",
  "training.self",
];

const MANAGER: Permission[] = [
  ...EMPLOYEE,
  "employee.view.team",
  "attendance.view.team",
  "attendance.correction.review.team",
  "overtime.approve.team",
  "leave.approve.team",
  "performance.review.team",
  "training.view.team",
  "reports.team",
  "recruitment.feedback",
];

const HR_ADMIN: Permission[] = [
  ...MANAGER,
  "announcement.manage",
  "employee.view.all",
  "employee.create",
  "employee.update",
  "employee.lifecycle",
  "employee.sensitive.view",
  "employee.documents.manage",
  "org.manage",
  "attendance.view.all",
  "attendance.manage",
  "attendance.correction.review.all",
  "attendance.configure",
  "overtime.approve.all",
  "leave.approve.hr",
  "leave.view.all",
  "leave.configure",
  "leave.balance.adjust",
  "payroll.view",
  "payroll.process",
  "payroll.approve",
  "payroll.configure",
  "salary.manage",
  "recruitment.view",
  "recruitment.manage",
  "performance.manage",
  "training.manage",
  "reports.hr",
  "reports.payroll",
];

/**
 * HR Executive: day-to-day HR operations (employee records, attendance, leave, payroll
 * preparation, recruitment, training) without the HR Administrator's control functions.
 * Deliberately excluded: payroll approval/configuration, salary changes, sensitive identifier
 * reveal, separations/terminations, leave balance adjustment and policy, overtime final
 * approval, organisation/shift configuration, performance cycle management and payroll reports.
 * This keeps the payroll maker (HR Executive) separate from the checker (HR Administrator).
 */
const HR_EXECUTIVE: Permission[] = [
  ...EMPLOYEE,
  "announcement.manage",
  "employee.view.all",
  "employee.create",
  "employee.update",
  "employee.documents.manage",
  "attendance.view.all",
  "attendance.manage",
  "attendance.correction.review.all",
  "leave.view.all",
  "leave.approve.hr",
  "payroll.view",
  "payroll.process",
  "recruitment.view",
  "recruitment.manage",
  "recruitment.feedback",
  "training.manage",
  "reports.hr",
];

/**
 * Super Administrator: full system administration plus HR visibility, but — by default and
 * by design (segregation of duties) — no payroll processing/approval and no sensitive
 * identifier access. These can be granted through Role Management if the business wants it.
 */
const SUPER_ADMIN: Permission[] = [
  ...MANAGER,
  "announcement.manage",
  "employee.view.all",
  "employee.create",
  "employee.update",
  "employee.lifecycle",
  "org.manage",
  "attendance.view.all",
  "attendance.configure",
  "leave.view.all",
  "leave.configure",
  "recruitment.view",
  "performance.manage",
  "training.manage",
  "reports.hr",
  "user.manage",
  "role.manage",
  "settings.manage",
  "audit.view",
];

export const SYSTEM_ROLES = {
  SUPER_ADMIN: { name: "Super Administrator", description: "System administration, security and configuration", permissions: SUPER_ADMIN },
  HR_ADMIN: { name: "HR Administrator", description: "HR operations: employees, attendance, leave, payroll, recruitment, performance, training", permissions: HR_ADMIN },
  HR_EXECUTIVE: { name: "HR Executive", description: "Operational HR: employee records, attendance, leave (HR stage), payroll preparation, recruitment and training — no approvals of pay, policy or configuration", permissions: HR_EXECUTIVE },
  MANAGER: { name: "Department Manager", description: "Team-level approvals, attendance and performance", permissions: MANAGER },
  EMPLOYEE: { name: "Employee", description: "Employee self-service", permissions: EMPLOYEE },
} as const;

export type SystemRoleKey = keyof typeof SYSTEM_ROLES;
