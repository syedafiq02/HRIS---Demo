import type { Metadata } from "next";
import Link from "next/link";
import { Bell } from "lucide-react";
import { db } from "@/lib/db";
import { requireAuth } from "@/server/auth/current";
import { EmptyState, PageHeader, Pager, Section } from "@/components/app/ui-kit";
import { fmtDateTime, humanize, relativeTime } from "@/lib/format";
import { spPage } from "@/lib/search-params";
import { MarkAllRead, MarkRead } from "./buttons";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  const ctx = await requireAuth();
  const params = await searchParams;
  const page = spPage(params);
  const unreadOnly = params.filter === "unread";
  const where = { userId: ctx.userId, ...(unreadOnly ? { readAt: null } : {}) };
  const [rows, total, unread] = await Promise.all([
    db.notification.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * 25, take: 25 }),
    db.notification.count({ where }),
    db.notification.count({ where: { userId: ctx.userId, readAt: null } }),
  ]);
  return (
    <>
      <PageHeader title="Notifications" description={`${unread} unread`} actions={unread ? <MarkAllRead /> : undefined} />
      <div className="mb-3 flex gap-3 text-sm">
        <Link href="/notifications" className={unreadOnly ? "text-muted-foreground hover:text-foreground" : "font-medium text-primary"}>All</Link>
        <Link href="/notifications?filter=unread" className={unreadOnly ? "font-medium text-primary" : "text-muted-foreground hover:text-foreground"}>Unread</Link>
      </div>
      <Section contentClassName="px-0 py-0">
        {rows.length ? (
          <ul className="divide-y">
            {rows.map((n) => (
              <li key={n.id} className={`flex items-start gap-3 px-5 py-3.5 ${n.readAt ? "" : "bg-blue-50/50"}`}>
                <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.readAt ? "bg-transparent" : "bg-blue-600"}`} aria-label={n.readAt ? undefined : "Unread"} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {n.link?.startsWith("/") ? <Link href={n.link} className="hover:underline">{n.title}</Link> : n.title}
                    <span className="ml-2 text-xs font-normal text-muted-foreground">{humanize(n.type)}</span>
                  </p>
                  <p className="text-sm text-muted-foreground">{n.body}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground" title={fmtDateTime(n.createdAt)}>{relativeTime(n.createdAt)}</p>
                </div>
                {!n.readAt && <MarkRead id={n.id} />}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={<Bell />} title={unreadOnly ? "No unread notifications" : "No notifications yet"} />
        )}
        <Pager page={page} pageSize={25} total={total} basePath="/notifications" query={{ filter: unreadOnly ? "unread" : undefined }} />
      </Section>
    </>
  );
}
