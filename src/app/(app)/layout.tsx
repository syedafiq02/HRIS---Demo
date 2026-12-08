import { db } from "@/lib/db";
import { requireAuth, canAny } from "@/server/auth/current";
import { listNotifications, unreadCount } from "@/server/services/admin";
import { pendingApprovalCount } from "@/server/services/approvals";
import { NAV, type NavGroup } from "@/components/app/nav";
import { Sidebar } from "@/components/app/sidebar";
import { Topbar } from "@/components/app/topbar";
import { ForcedPasswordChange } from "./account/forced-password-change";

const ROLE_LABEL: Record<string, string> = { SUPER_ADMIN: "Super Admin", HR_ADMIN: "HR Admin", HR_EXECUTIVE: "HR Executive", MANAGER: "Manager", EMPLOYEE: "Employee" };

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const ctx = await requireAuth();
  const user = await db.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { mustChangePassword: true } });

  const groups: NavGroup[] = NAV.map((g) => ({ ...g, items: g.items.filter((i) => canAny(ctx, ...i.anyOf)) })).filter((g) => g.items.length);
  const [notifications, unread, approvals] = [await listNotifications(ctx.userId, { take: 10 }), await unreadCount(ctx.userId), await pendingApprovalCount(ctx)];

  return (
    <div className="min-h-screen bg-background">
      <Sidebar groups={groups} badges={{ "/approvals": approvals }} />
      <div className="lg:pl-64">
        <Topbar
          user={{ name: ctx.name, email: ctx.email, roles: ctx.roles.map((r) => ROLE_LABEL[r] ?? r) }}
          groups={groups}
          badges={{ "/approvals": approvals }}
          unread={unread}
          notifications={notifications.map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, createdAt: n.createdAt.toISOString(), readAt: n.readAt?.toISOString() ?? null }))}
        />
        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8">{user.mustChangePassword ? <ForcedPasswordChange /> : children}</main>
      </div>
    </div>
  );
}
