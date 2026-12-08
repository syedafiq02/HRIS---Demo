import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requirePagePermission, can } from "@/server/auth/current";
import { listReviews } from "@/server/services/performance";
import { EmptyState, FilterBar, FilterField, NativeSelect, PageHeader, Section, StatCard, StatusBadge } from "@/components/app/ui-kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate, fmtInt, fmtNum, humanize } from "@/lib/format";
import { spUuid } from "@/lib/search-params";
import { fromDbDate } from "@/lib/time";
import { CycleActions, CycleDialog } from "../forms";

export const metadata: Metadata = { title: "Performance Reviews" };

export default async function ReviewsPage({ searchParams }: PageProps<"/performance/reviews">) {
  const ctx = await requirePagePermission("performance.review.team", "performance.manage");
  const cycles = await db.performanceCycle.findMany({ orderBy: { startDate: "desc" }, include: { _count: { select: { reviews: true } } } });
  const requested = spUuid(await searchParams, "cycleId");
  const cycleId = requested ?? cycles.find((c) => c.status === "ACTIVE")?.id ?? cycles[0]?.id;
  const reviews = cycleId ? await listReviews(ctx, cycleId) : [];
  const manage = can(ctx, "performance.manage");
  const count = (s: string) => reviews.filter((r) => r.status === s).length;
  const scored = reviews.filter((r) => r.overallScore && ["COMPLETED", "ACKNOWLEDGED"].includes(r.status));
  const avg = scored.length ? scored.reduce((a, r) => a + Number(r.overallScore), 0) / scored.length : null;

  return (
    <>
      <PageHeader title="Performance Reviews" description={manage ? "Review cycles and every employee's review." : "Reviews for employees in your team."} actions={manage ? <CycleDialog /> : undefined} />
      {manage && (
        <Section title="Review cycles" contentClassName="px-0 py-0" className="mb-4">
          {cycles.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Cycle</TableHead>
                  <TableHead>Period</TableHead>
                  <TableHead>Self-assessment due</TableHead>
                  <TableHead>Manager review due</TableHead>
                  <TableHead className="text-right">Reviews</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="pr-5 text-right" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {cycles.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="pl-5">
                      <Link href={`/performance/reviews?cycleId=${c.id}`} className="font-medium text-primary hover:underline">{c.name}</Link>
                      <span className="block text-xs text-muted-foreground">{humanize(c.periodType)}</span>
                    </TableCell>
                    <TableCell className="tabular">{fmtDate(fromDbDate(c.startDate))} – {fmtDate(fromDbDate(c.endDate))}</TableCell>
                    <TableCell className="tabular">{fmtDate(fromDbDate(c.selfAssessmentDue))}</TableCell>
                    <TableCell className="tabular">{fmtDate(fromDbDate(c.managerReviewDue))}</TableCell>
                    <TableCell className="text-right tabular">{fmtInt(c._count.reviews)}</TableCell>
                    <TableCell><StatusBadge status={c.status} /></TableCell>
                    <TableCell className="pr-5"><CycleActions id={c.id} status={c.status} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <EmptyState title="No review cycles" description="Create a cycle, then activate it to start reviews." />
          )}
        </Section>
      )}
      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Awaiting self-assessment" value={fmtInt(count("SELF_ASSESSMENT"))} />
        <StatCard label="Awaiting manager review" value={fmtInt(count("MANAGER_REVIEW"))} tone="warning" />
        <StatCard label="Completed" value={fmtInt(count("COMPLETED") + count("ACKNOWLEDGED"))} tone="success" />
        <StatCard label="Average score" value={avg ? fmtNum(avg, 2) : "—"} tone="blue" hint="Completed reviews, 1–5" />
      </div>
      <Section title="Reviews" contentClassName="px-0 py-0">
        <FilterBar action="/performance/reviews">
          <FilterField label="Cycle">
            <NativeSelect name="cycleId" defaultValue={cycleId} placeholder={null} options={cycles.map((c) => ({ value: c.id, label: c.name }))} />
          </FilterField>
        </FilterBar>
        {reviews.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Employee</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Reviewer</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Score</TableHead>
                <TableHead className="pr-5">Rating</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {reviews.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="pl-5">
                    <Link href={`/performance/reviews/${r.id}`} className="font-medium text-primary hover:underline">
                      {r.employee.firstName} {r.employee.lastName}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{r.employee.employeeNo}</span>
                  </TableCell>
                  <TableCell>{r.employee.department?.name ?? "—"}</TableCell>
                  <TableCell>{r.reviewer ? `${r.reviewer.firstName} ${r.reviewer.lastName}` : "—"}</TableCell>
                  <TableCell><StatusBadge status={r.status} /></TableCell>
                  <TableCell className="text-right tabular">{r.overallScore ? fmtNum(Number(r.overallScore), 2) : "—"}</TableCell>
                  <TableCell className="pr-5">{r.overallRating ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState title="No reviews in this cycle" />
        )}
      </Section>
    </>
  );
}
