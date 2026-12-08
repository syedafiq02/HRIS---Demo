import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Progress } from "@/components/ui/progress";
import { StatusBadge } from "@/components/app/ui-kit";
import { fmtDate } from "@/lib/format";
import { fromDbDate } from "@/lib/time";
import { GoalDialog, GoalProgressDialog } from "./forms";

type G = { id: string; employeeId: string; cycleId: string; title: string; description: string | null; kpi: string | null; target: string | null; weight: number; dueDate: Date | null; progress: number; status: string };

export function GoalsTable({ goals, editable, progressEditable }: { goals: G[]; editable: boolean; progressEditable: boolean }) {
  const total = goals.filter((g) => g.status !== "CANCELLED").reduce((a, g) => a + g.weight, 0);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-5">Goal</TableHead>
          <TableHead>Target</TableHead>
          <TableHead className="text-right">Weight</TableHead>
          <TableHead>Due</TableHead>
          <TableHead className="w-48">Progress</TableHead>
          <TableHead className="pr-5 text-right" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {goals.map((g) => (
          <TableRow key={g.id}>
            <TableCell className="pl-5">
              <span className="font-medium">{g.title}</span>
              {g.kpi && <span className="block text-xs text-muted-foreground">KPI: {g.kpi}</span>}
            </TableCell>
            <TableCell className="text-sm">{g.target ?? "—"}</TableCell>
            <TableCell className="text-right tabular">{g.weight}%</TableCell>
            <TableCell className="tabular">{g.dueDate ? fmtDate(fromDbDate(g.dueDate)) : "—"}</TableCell>
            <TableCell>
              <div className="flex items-center gap-2">
                <Progress value={g.progress} className="h-1.5 flex-1" aria-label={`${g.progress}% complete`} />
                <span className="w-9 text-right text-xs tabular">{g.progress}%</span>
              </div>
              {g.status !== "IN_PROGRESS" && <StatusBadge status={g.status} className="mt-1" />}
            </TableCell>
            <TableCell className="pr-5 text-right whitespace-nowrap">
              {progressEditable && <GoalProgressDialog id={g.id} progress={g.progress} status={g.status} />}
              {editable && <GoalDialog employeeId={g.employeeId} cycleId={g.cycleId} goal={{ ...g, dueDate: g.dueDate ? fromDbDate(g.dueDate) : null }} />}
            </TableCell>
          </TableRow>
        ))}
        <TableRow>
          <TableCell className="pl-5 text-sm text-muted-foreground" colSpan={2}>
            Goals total
          </TableCell>
          <TableCell className={`text-right font-medium tabular ${total > 100 ? "text-red-600" : ""}`}>{total}%</TableCell>
          <TableCell colSpan={3} className="text-xs text-muted-foreground">
            {total < 100 ? `${100 - total}% is shared by core competencies` : ""}
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  );
}
