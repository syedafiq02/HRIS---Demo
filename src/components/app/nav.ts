import type { Permission } from "@/server/auth/permissions";

export type NavIcon =
  | "dashboard" | "clock" | "calendar" | "wallet" | "target" | "graduation" | "users" | "inbox" | "timer" | "briefcase"
  | "banknote" | "chart" | "megaphone" | "shield" | "key" | "building" | "settings" | "scroll" | "user" | "bell" | "calendarCheck" | "receipt";

export type NavItem = { title: string; href: string; icon: NavIcon; anyOf: Permission[]; exact?: boolean };
export type NavGroup = { label: string; items: NavItem[] };

/** Single source of truth for navigation. Items are filtered server-side by permission. */
export const NAV: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { title: "Dashboard", href: "/dashboard", icon: "dashboard", anyOf: ["dashboard.view"] },
      { title: "Announcements", href: "/announcements", icon: "megaphone", anyOf: ["announcement.view"] },
    ],
  },
  {
    label: "My workspace",
    items: [
      { title: "My Attendance", href: "/attendance", icon: "clock", anyOf: ["attendance.clock"], exact: true },
      { title: "My Leave", href: "/leave", icon: "calendar", anyOf: ["leave.apply"], exact: true },
      { title: "My Payslips", href: "/payslips", icon: "receipt", anyOf: ["payslip.view.self"] },
      { title: "My Performance", href: "/performance", icon: "target", anyOf: ["performance.self"], exact: true },
      { title: "Training", href: "/training", icon: "graduation", anyOf: ["training.self", "training.manage"] },
    ],
  },
  {
    label: "People",
    items: [
      { title: "Approvals", href: "/approvals", icon: "inbox", anyOf: ["leave.approve.team", "leave.approve.hr", "overtime.approve.team", "overtime.approve.all", "attendance.correction.review.team", "attendance.correction.review.all"] },
      { title: "Employees", href: "/employees", icon: "users", anyOf: ["employee.view.team", "employee.view.all"] },
      { title: "Attendance", href: "/attendance/records", icon: "timer", anyOf: ["attendance.view.team", "attendance.view.all"] },
      { title: "Leave Management", href: "/leave/manage", icon: "calendarCheck", anyOf: ["leave.view.all", "leave.approve.team"] },
      { title: "Performance Reviews", href: "/performance/reviews", icon: "target", anyOf: ["performance.manage", "performance.review.team"] },
    ],
  },
  {
    label: "HR operations",
    items: [
      { title: "Payroll", href: "/payroll", icon: "banknote", anyOf: ["payroll.view"] },
      { title: "Recruitment", href: "/recruitment", icon: "briefcase", anyOf: ["recruitment.view", "recruitment.feedback"] },
      { title: "Reports", href: "/reports", icon: "chart", anyOf: ["reports.team", "reports.hr", "reports.payroll"] },
    ],
  },
  {
    label: "Administration",
    items: [
      { title: "Users", href: "/admin/users", icon: "user", anyOf: ["user.manage"] },
      { title: "Roles & Permissions", href: "/admin/roles", icon: "key", anyOf: ["role.manage"] },
      { title: "Organisation", href: "/admin/organization", icon: "building", anyOf: ["org.manage"] },
      { title: "Settings", href: "/admin/settings", icon: "settings", anyOf: ["settings.manage", "attendance.configure", "leave.configure", "payroll.configure"] },
      { title: "Audit Log", href: "/admin/audit", icon: "scroll", anyOf: ["audit.view"] },
    ],
  },
];

/** Breadcrumb labels for path segments. */
export const SEGMENT_LABELS: Record<string, string> = {
  dashboard: "Dashboard", attendance: "Attendance", records: "Records", leave: "Leave", manage: "Manage", payslips: "Payslips", performance: "Performance", reviews: "Reviews",
  training: "Training", approvals: "Approvals", employees: "Employees", new: "New", payroll: "Payroll", periods: "Periods", runs: "Runs", settings: "Settings", recruitment: "Recruitment",
  vacancies: "Vacancies", applications: "Applications", candidates: "Candidates", reports: "Reports", admin: "Administration", users: "Users", roles: "Roles", organization: "Organisation",
  audit: "Audit Log", account: "My Account", notifications: "Notifications", announcements: "Announcements", cycles: "Cycles", interviews: "Interviews",
};
