import type { Metadata } from "next";
import { Megaphone, Pin } from "lucide-react";
import { requireAuth, can } from "@/server/auth/current";
import { listAnnouncements } from "@/server/services/admin";
import { orgOptions } from "@/server/services/organization";
import { EmptyState, PageHeader, StatusBadge } from "@/components/app/ui-kit";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { AnnouncementDialog, DeleteAnnouncement } from "./forms";

export const metadata: Metadata = { title: "Announcements" };

export default async function AnnouncementsPage() {
  const ctx = await requireAuth();
  const manage = can(ctx, "announcement.manage");
  const [items, org] = await Promise.all([listAnnouncements(ctx, 50), manage ? orgOptions() : null]);
  const now = new Date();
  return (
    <>
      <PageHeader title="Announcements" description="Company news and notices." actions={org ? <AnnouncementDialog departments={org.departments} /> : undefined} />
      {items.length ? (
        <div className="space-y-3">
          {items.map((a) => {
            const expired = a.expiresAt && a.expiresAt < now;
            return (
              <article key={a.id} className={`rounded-xl border bg-white p-5 shadow-xs ${a.isPinned ? "border-l-4 border-l-[#2563eb]" : ""}`}>
                <header className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 font-semibold">
                      {a.isPinned && <Pin className="size-4 text-[#2563eb]" aria-label="Pinned" />}
                      {a.title}
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      {fmtDateTime(a.publishedAt)} · {a.department?.name ?? "All staff"}
                      {a.expiresAt && ` · until ${fmtDate(a.expiresAt.toISOString().slice(0, 10))}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    {manage && expired && <StatusBadge status="EXPIRED" />}
                    {org && (
                      <>
                        <AnnouncementDialog departments={org.departments} item={{ id: a.id, title: a.title, body: a.body, departmentId: a.departmentId, isPinned: a.isPinned, expiresAt: a.expiresAt ? a.expiresAt.toISOString().slice(0, 10) : null }} />
                        <DeleteAnnouncement id={a.id} />
                      </>
                    )}
                  </div>
                </header>
                <p className="mt-3 text-sm whitespace-pre-line">{a.body}</p>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState icon={<Megaphone />} title="No announcements" />
      )}
    </>
  );
}
