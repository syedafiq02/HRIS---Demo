"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { FormDialog } from "@/components/app/form-dialog";
import { ConfirmAction } from "@/components/app/confirm-action";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { cycleSchema, goalProgressSchema, goalSchema } from "@/lib/validation/performance";
import { acknowledgeAction, activateCycleAction, closeCycleAction, goalProgressAction, managerReviewAction, remindAction, saveCycleAction, saveGoalAction, selfAssessmentAction } from "./actions";

export function CycleDialog() {
  return (
    <FormDialog
      title="New review cycle"
      description="Activating the cycle creates a review for every active employee, assigned to their manager."
      triggerLabel="New cycle"
      schema={cycleSchema}
      action={saveCycleAction}
      defaultValues={{ name: "", periodType: "ANNUAL", startDate: "", endDate: "", selfAssessmentDue: "", managerReviewDue: "" }}
      fields={[
        { name: "name", label: "Name", required: true, placeholder: "FY2027 Annual Review" },
        { name: "periodType", label: "Period", type: "select", options: [{ value: "QUARTERLY", label: "Quarterly" }, { value: "SEMI_ANNUAL", label: "Half-yearly" }, { value: "ANNUAL", label: "Annual" }], required: true },
        { name: "startDate", label: "Period start", type: "date", required: true },
        { name: "endDate", label: "Period end", type: "date", required: true },
        { name: "selfAssessmentDue", label: "Self-assessment due", type: "date", required: true },
        { name: "managerReviewDue", label: "Manager review due", type: "date", required: true },
      ]}
    />
  );
}

export function CycleActions({ id, status }: { id: string; status: string }) {
  return (
    <div className="flex justify-end gap-1">
      {status === "DRAFT" && <ConfirmAction label="Activate" size="xs" variant="default" title="Activate this cycle?" description="Reviews are created for all active employees and everyone is notified." action={() => activateCycleAction({ id })} confirmLabel="Activate" />}
      {status === "ACTIVE" && (
        <>
          <ConfirmAction label="Send reminders" size="xs" title="Remind outstanding reviewers?" description="Employees with pending self-assessments and managers with pending evaluations are notified." action={() => remindAction({ id })} confirmLabel="Send" />
          <ConfirmAction label="Close" size="xs" variant="ghost" title="Close this cycle?" description="No further changes can be made to goals or reviews." action={() => closeCycleAction({ id })} confirmLabel="Close cycle" />
        </>
      )}
    </div>
  );
}

type Goal = { id: string; title: string; description: string | null; kpi: string | null; target: string | null; weight: number; dueDate: string | null };
export function GoalDialog({ employeeId, cycleId, goal }: { employeeId: string; cycleId: string; goal?: Goal }) {
  return (
    <FormDialog
      title={goal ? "Edit goal" : "Add goal"}
      description="Goal weights for the cycle may total at most 100%. The remainder is shared by core competencies."
      triggerLabel={goal ? "Edit" : "Add goal"}
      triggerVariant={goal ? "ghost" : "outline"}
      triggerSize={goal ? "xs" : "sm"}
      schema={goalSchema}
      action={saveGoalAction}
      hidden={{ employeeId, cycleId, ...(goal ? { id: goal.id } : {}) }}
      defaultValues={{ title: goal?.title ?? "", description: goal?.description ?? "", kpi: goal?.kpi ?? "", target: goal?.target ?? "", weight: goal?.weight ?? 20, dueDate: goal?.dueDate ?? "" }}
      fields={[
        { name: "title", label: "Goal", required: true, span: 2 },
        { name: "kpi", label: "KPI / measure" },
        { name: "target", label: "Target" },
        { name: "weight", label: "Weight (%)", type: "number", step: "5", required: true },
        { name: "dueDate", label: "Due date", type: "date" },
        { name: "description", label: "Description", type: "textarea" },
      ]}
    />
  );
}

export function GoalProgressDialog({ id, progress, status }: { id: string; progress: number; status: string }) {
  return (
    <FormDialog
      title="Update progress"
      triggerLabel="Update"
      triggerVariant="ghost"
      triggerSize="xs"
      schema={goalProgressSchema}
      action={goalProgressAction}
      hidden={{ id }}
      defaultValues={{ progress, status }}
      fields={[
        { name: "progress", label: "Progress (%)", type: "number", step: "5", required: true },
        { name: "status", label: "Status", type: "select", options: [{ value: "NOT_STARTED", label: "Not started" }, { value: "IN_PROGRESS", label: "In progress" }, { value: "COMPLETED", label: "Completed" }, { value: "CANCELLED", label: "Cancelled" }], required: true },
      ]}
    />
  );
}

type Criterion = { criterion: string; goalId: string | null; weight: number; selfScore?: number | null };
const SCALE = ["Unsatisfactory", "Needs improvement", "Meets expectations", "Exceeds expectations", "Outstanding"];

/** Scoring form for self-assessment or manager evaluation (1–5 per criterion). */
export function ScoreForm({ reviewId, criteria, mode }: { reviewId: string; criteria: Criterion[]; mode: "self" | "manager" }) {
  const [scores, setScores] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [comments, setComments] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = () =>
    start(async () => {
      setError(null);
      const missing = criteria.filter((c) => !scores[c.criterion]);
      if (missing.length) return setError(`Score every criterion (${missing.length} missing).`);
      const payload = { reviewId, comments, scores: criteria.map((c) => ({ criterion: c.criterion, goalId: c.goalId, weight: c.weight, score: Number(scores[c.criterion]), comment: notes[c.criterion] || null })) };
      const r = mode === "self" ? await selfAssessmentAction(payload) : await managerReviewAction(payload);
      if (r.ok) toast.success(r.message ?? "Submitted");
      else setError(r.error);
    });
  return (
    <div className="space-y-4">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="divide-y rounded-lg border">
        {criteria.map((c) => (
          <div key={c.criterion} className="grid gap-2 p-3 sm:grid-cols-[1fr_auto]">
            <div>
              <p className="text-sm font-medium">
                {c.criterion} <span className="text-xs font-normal text-muted-foreground">· {c.goalId ? "goal" : "competency"} · weight {c.weight}%</span>
              </p>
              {mode === "manager" && c.selfScore != null && <p className="text-xs text-muted-foreground">Self-rating: {c.selfScore} — {SCALE[c.selfScore - 1]}</p>}
              <input aria-label={`Comment on ${c.criterion}`} className="mt-1.5 h-8 w-full rounded-md border px-2 text-sm" placeholder="Evidence / comment (optional)" value={notes[c.criterion] ?? ""} onChange={(e) => setNotes({ ...notes, [c.criterion]: e.target.value })} />
            </div>
            <div className="flex items-start gap-1" role="radiogroup" aria-label={`Score for ${c.criterion}`}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={scores[c.criterion] === String(n)}
                  title={SCALE[n - 1]}
                  onClick={() => setScores({ ...scores, [c.criterion]: String(n) })}
                  className={`size-9 rounded-md border text-sm font-medium transition-colors ${scores[c.criterion] === String(n) ? "border-primary bg-primary text-white" : "bg-white hover:bg-muted"}`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Scale: {SCALE.map((s, i) => `${i + 1} ${s}`).join(" · ")}</p>
      <div>
        <label htmlFor="overall" className="text-sm font-medium">
          {mode === "self" ? "Summary of your performance" : "Overall evaluation"}
        </label>
        <Textarea id="overall" rows={4} value={comments} onChange={(e) => setComments(e.target.value)} className="mt-1.5" />
      </div>
      <div className="flex justify-end">
        <Button onClick={submit} disabled={pending}>
          {pending ? "Submitting…" : mode === "self" ? "Submit self-assessment" : "Submit evaluation"}
        </Button>
      </div>
    </div>
  );
}

export function AcknowledgeButton({ id }: { id: string }) {
  return <ConfirmAction label="Acknowledge review" variant="default" title="Acknowledge this review?" description="Acknowledging confirms you have read the evaluation; it does not mean you agree. Raise disagreements with HR." action={() => acknowledgeAction({ id })} confirmLabel="Acknowledge" />;
}
