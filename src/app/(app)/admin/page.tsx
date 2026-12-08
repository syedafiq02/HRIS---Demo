import { forbidden, redirect } from "next/navigation";
import { requireAuth, can } from "@/server/auth/current";

/** /admin has no page of its own: send the user to the first admin screen they may open. */
export default async function AdminIndex() {
  const ctx = await requireAuth();
  if (can(ctx, "user.manage")) redirect("/admin/users");
  if (can(ctx, "role.manage")) redirect("/admin/roles");
  if (can(ctx, "org.manage")) redirect("/admin/organization");
  if (can(ctx, "settings.manage") || can(ctx, "leave.configure") || can(ctx, "attendance.configure") || can(ctx, "payroll.configure")) redirect("/admin/settings");
  if (can(ctx, "audit.view")) redirect("/admin/audit");
  forbidden();
}
