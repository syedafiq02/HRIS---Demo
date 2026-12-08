import type { Metadata } from "next";
import { requireAuth, can } from "@/server/auth/current";
import { assertUuidParam, loadOr404 } from "@/server/page";
import { getReviewForUser, reviewCriteria } from "@/server/services/performance";
import { DescriptionList, EmptyState, PageHeader, Section, StatusBadge } from "@/components/app/ui-kit";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate, fmtDateTime, fmtNum } from "@/lib/format";
import { fromDbDate } from "@/lib/time";
import { AcknowledgeButton, GoalDialog, ScoreForm } from "../../forms";
import { GoalsTable } from "../../goals-table";

export const metadata: Metadata = { title: "Performance review" };

export default async function ReviewPage({ params }: PageProps<"/performance/reviews/[id]">) {
  const id = assertUuidParam((await params).id);
  const ctx = await requireAuth();
  const { review: r, goals, access } = await loadOr404(getReviewForUser(ctx, id));
  const name = `${r.employee.firstName} ${r.employee.lastName}`;
  const active = r.cycle.status === "ACTIVE";
  const goalsEditable = active && r.status === "SELF_ASSESSMENT" && (access.isSelf || access.canManagerReview);
  const showSelfForm = access.isSelf && active && r.status === "SELF_ASSESSMENT";
  const showManagerForm = access.canManagerReview && active && r.status === "MANAGER_REVIEW";
  const criteria = showSelfForm || showManagerForm ? await reviewCriteria(r.id) : [];
  const selfByCriterion = new Map(r.scores.map((s) => [s.criterion, s.selfScore]));
  const done = ["COMPLETED", "ACKNOWLEDGED"].includes(r.status);

  return (
    <>
      <PageHeader
        title={access.isSelf ? `My review — ${r.cycle.name}` : `${name} — ${r.cycle.name}`}
        back={access.isSelf ? { href: "/performance", label: "My Performance" } : { href: `/performance/reviews?cycleId=${r.cycleId}`, label: "Performance Reviews" }}
        description={
          <span className="flex items-center gap-2">
            {r.employee.employeeNo} · {r.employee.position?.title ?? "—"} <StatusBadge status={r.status} />
          </span>
        }
        actions={access.isSelf && r.status === "COMPLETED" ? <AcknowledgeButton id={r.id} /> : undefined}
      />
      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Section title="Cycle">
          <DescriptionList
            columns={1}
            items={[
              { label: "Period", value: `${fmtDate(fromDbDate(r.cycle.startDate))} – ${fmtDate(fromDbDate(r.cycle.endDate))}` },
              { label: "Self-assessment due", value: fmtDate(fromDbDate(r.cycle.selfAssessmentDue)) },
              { label: "Manager review due", value: fmtDate(fromDbDate(r.cycle.managerReviewDue)) },
              { label: "Reviewer", value: r.reviewer ? `${r.reviewer.firstName} ${r.reviewer.lastName}` : "Not assigned" },
            ]}
          />
        </Section>
        <Section title="Outcome" className="lg:col-span-2">
          {done && r.overallScore ? (
            <div className="flex flex-wrap items-center gap-6">
              <div>
                <p className="text-4xl font-semibold tabular">{fmtNum(Number(r.overallScore), 2)}</p>
                <p className="text-sm text-muted-foreground">weighted score out of 5</p>
              </div>
              <div>
                <p className="text-lg font-semibold">{r.overallRating}</p>
                <p className="text-sm text-muted-foreground">
                  Evaluated {r.managerSubmittedAt ? fmtDateTime(r.managerSubmittedAt) : ""}
                  {r.acknowledgedAt ? ` · acknowledged ${fmtDateTime(r.acknowledgedAt)}` : ""}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {r.status === "SELF_ASSESSMENT" ? "Waiting for the self-assessment." : r.status === "MANAGER_REVIEW" ? "Self-assessment submitted. Waiting for the manager's evaluation." : "Not yet evaluated."}
            </p>
          )}
        </Section>
      </div>
      <Section title="Goals" contentClassName="px-0 py-0" className="mb-4" actions={goalsEditable ? <GoalDialog employeeId={r.employeeId} cycleId={r.cycleId} /> : undefined}>
        {goals.length ? <GoalsTable goals={goals} editable={goalsEditable} progressEditable={active && (access.isSelf || access.canManagerReview)} /> : <EmptyState title="No goals set for this cycle" />}
      </Section>
      {showSelfForm && (
        <Section title="Self-assessment" description="Rate yourself against each goal and competency. Your manager sees these ratings when evaluating you.">
          <ScoreForm reviewId={r.id} criteria={criteria} mode="self" />
        </Section>
      )}
      {showManagerForm && (
        <Section title="Manager evaluation" description="The employee sees your scores and comments once you submit.">
          {r.selfComments && (
            <Alert className="mb-4">
              <AlertDescription>
                <span className="font-medium">Employee summary: </span>
                {r.selfComments}
              </AlertDescription>
            </Alert>
          )}
          <ScoreForm reviewId={r.id} criteria={criteria.map((c) => ({ ...c, selfScore: selfByCriterion.get(c.criterion) ?? null }))} mode="manager" />
        </Section>
      )}
      {!showSelfForm && !showManagerForm && r.scores.length > 0 && (
        <Section title="Scores" contentClassName="px-0 py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Criterion</TableHead>
                <TableHead className="text-right">Weight</TableHead>
                <TableHead className="text-right">Self</TableHead>
                <TableHead className="text-right">Manager</TableHead>
                <TableHead className="pr-5">Comment</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.scores.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="pl-5 font-medium">{s.criterion}</TableCell>
                  <TableCell className="text-right tabular">{s.weight}%</TableCell>
                  <TableCell className="text-right tabular">{s.selfScore ?? "—"}</TableCell>
                  <TableCell className="text-right tabular">{s.managerScore ?? "—"}</TableCell>
                  <TableCell className="pr-5 text-sm text-muted-foreground">{s.comment ?? ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            {r.selfComments && (
              <div>
                <p className="text-sm font-semibold">Employee summary</p>
                <p className="text-sm whitespace-pre-line text-muted-foreground">{r.selfComments}</p>
              </div>
            )}
            {r.managerComments && (
              <div>
                <p className="text-sm font-semibold">Manager evaluation</p>
                <p className="text-sm whitespace-pre-line text-muted-foreground">{r.managerComments}</p>
              </div>
            )}
          </div>
        </Section>
      )}
      {!can(ctx, "performance.manage") && !access.isSelf && !access.canManagerReview && <p className="text-sm text-muted-foreground">Read-only.</p>}
    </>
  );
}
