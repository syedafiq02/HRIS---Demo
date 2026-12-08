import type { Metadata } from "next";
import Link from "next/link";
import { Target } from "lucide-react";
import { requirePagePermission } from "@/server/auth/current";
import { myPerformance } from "@/server/services/performance";
import { EmptyState, PageHeader, Section, StatCard, StatusBadge } from "@/components/app/ui-kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate, fmtNum } from "@/lib/format";
import { fromDbDate } from "@/lib/time";
import { GoalDialog } from "./forms";
import { GoalsTable } from "./goals-table";

export const metadata: Metadata = { title: "My Performance" };

export default async function MyPerformancePage() {
  const ctx = await requirePagePermission("performance.self");
  const { reviews, goals, activeCycle } = await myPerformance(ctx);
  const current = activeCycle ? reviews.find((r) => r.cycleId === activeCycle.id) : null;
  const goalsEditable = !!current && current.status === "SELF_ASSESSMENT";
  const lastScored = reviews.find((r) => r.overallScore && ["COMPLETED", "ACKNOWLEDGED"].includes(r.status));
  return (
    <>
      <PageHeader title="My Performance" description="Your goals for the current cycle and your review history." />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard label="Current cycle" value={activeCycle?.name ?? "None active"} hint={activeCycle ? `Self-assessment due ${fmtDate(fromDbDate(activeCycle.selfAssessmentDue))}` : undefined} tone="blue" />
        <StatCard label="Review status" value={current ? <StatusBadge status={current.status} /> : "—"} hint={current ? <Link className="text-primary hover:underline" href={`/performance/reviews/${current.id}`}>Open review</Link> : undefined} />
        <StatCard label="Last rating" value={lastScored ? fmtNum(Number(lastScored.overallScore), 2) : "—"} hint={lastScored ? `${lastScored.overallRating} · ${lastScored.cycle.name}` : undefined} tone="success" />
      </div>
      {activeCycle && ctx.employeeId && (
        <Section
          title={`Goals — ${activeCycle.name}`}
          description={goalsEditable ? "Agree goals with your manager. They lock when you submit your self-assessment." : "Goals are locked for this cycle."}
          contentClassName="px-0 py-0"
          className="mb-4"
          actions={goalsEditable ? <GoalDialog employeeId={ctx.employeeId} cycleId={activeCycle.id} /> : undefined}
        >
          {goals.length ? <GoalsTable goals={goals} editable={goalsEditable} progressEditable={activeCycle.status === "ACTIVE"} /> : <EmptyState icon={<Target />} title="No goals yet" description="Add 3–5 measurable goals for this cycle." />}
        </Section>
      )}
      <Section title="Review history" contentClassName="px-0 py-0">
        {reviews.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Cycle</TableHead>
                <TableHead>Period</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Score</TableHead>
                <TableHead className="pr-5">Rating</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {reviews.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="pl-5">
                    <Link className="font-medium text-primary hover:underline" href={`/performance/reviews/${r.id}`}>
                      {r.cycle.name}
                    </Link>
                  </TableCell>
                  <TableCell className="tabular">
                    {fmtDate(fromDbDate(r.cycle.startDate))} – {fmtDate(fromDbDate(r.cycle.endDate))}
                  </TableCell>
                  <TableCell><StatusBadge status={r.status} /></TableCell>
                  <TableCell className="text-right tabular">{r.overallScore && ["COMPLETED", "ACKNOWLEDGED"].includes(r.status) ? fmtNum(Number(r.overallScore), 2) : "—"}</TableCell>
                  <TableCell className="pr-5">{["COMPLETED", "ACKNOWLEDGED"].includes(r.status) ? (r.overallRating ?? "—") : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState title="No reviews yet" />
        )}
      </Section>
    </>
  );
}
