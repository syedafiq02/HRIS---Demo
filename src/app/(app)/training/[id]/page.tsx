import type { Metadata } from "next";
import { db } from "@/lib/db";
import { jsonStringArray } from "@/lib/json-array";
import { requirePagePermission, can } from "@/server/auth/current";
import { assertUuidParam, loadOr404 } from "@/server/page";
import { getProgramme } from "@/server/services/training";
import { orgOptions } from "@/server/services/organization";
import { managedEmployeeIds } from "@/server/auth/scope";
import { DescriptionList, EmptyState, PageHeader, Section, StatusBadge } from "@/components/app/ui-kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate, fmtDateTime, fmtMoney, fmtNum, fmtTime, humanize } from "@/lib/format";
import { fromDbDate } from "@/lib/time";
import { AssignDialog, AttendanceCheckbox, OutcomeDialog, ProgrammeDialog, SessionDialog } from "../forms";

export const metadata: Metadata = { title: "Training programme" };

export default async function ProgrammePage({ params }: PageProps<"/training/[id]">) {
  const id = assertUuidParam((await params).id);
  const ctx = await requirePagePermission("training.self", "training.manage", "training.view.team");
  const { programme: p, seatsTaken } = await loadOr404(getProgramme(ctx, id));
  const manage = can(ctx, "training.manage");
  const closed = ["COMPLETED", "CANCELLED"].includes(p.status);
  let assignable: { value: string; label: string }[] = [];
  if (!closed && (manage || can(ctx, "training.view.team"))) {
    const org = await orgOptions();
    const team = manage ? null : new Set(ctx.employeeId ? await managedEmployeeIds(ctx.employeeId) : []);
    const enrolled = new Set(p.enrollments.filter((e) => e.status !== "CANCELLED").map((e) => e.employeeId));
    assignable = org.employees.filter((o) => (!team || team.has(o.value)) && !enrolled.has(o.value));
  }
  const categories = manage ? await db.trainingCategory.findMany({ orderBy: { name: "asc" } }) : [];
  const confirmed = p.enrollments.filter((e) => !["CANCELLED", "WAITLISTED"].includes(e.status));

  return (
    <>
      <PageHeader
        title={p.title}
        back={{ href: "/training", label: "Training" }}
        description={
          <span className="flex items-center gap-2">
            {p.code} · {p.category.name} <StatusBadge status={p.status} />
          </span>
        }
        actions={
          <div className="flex gap-2">
            {manage && (
              <ProgrammeDialog
                categories={categories.map((c) => ({ value: c.id, label: c.name }))}
                programme={{
                  id: p.id, title: p.title, categoryId: p.categoryId, description: p.description, provider: p.provider ?? "", trainer: p.trainer ?? "", mode: p.mode, location: p.location ?? "",
                  startDate: fromDbDate(p.startDate), endDate: fromDbDate(p.endDate), durationHours: Number(p.durationHours), capacity: p.capacity, cost: Number(p.cost), skills: jsonStringArray(p.skills).join(", "),
                  isMandatory: p.isMandatory, hrdfClaimable: p.hrdfClaimable, status: p.status,
                }}
              />
            )}
            {manage && !closed && <SessionDialog programmeId={p.id} />}
            {assignable.length > 0 && <AssignDialog programmeId={p.id} employees={assignable} />}
          </div>
        }
      />
      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Section title="About" className="lg:col-span-2">
          <p className="text-sm whitespace-pre-line">{p.description}</p>
          {jsonStringArray(p.skills).length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {jsonStringArray(p.skills).map((s) => <span key={s} className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs text-blue-800">{s}</span>)}
            </div>
          )}
        </Section>
        <Section title="Details">
          <DescriptionList
            columns={1}
            items={[
              { label: "Dates", value: `${fmtDate(fromDbDate(p.startDate))} – ${fmtDate(fromDbDate(p.endDate))}` },
              { label: "Mode / location", value: `${humanize(p.mode)}${p.location ? ` · ${p.location}` : ""}` },
              { label: "Provider / trainer", value: [p.provider, p.trainer].filter(Boolean).join(" · ") || "—" },
              { label: "Duration", value: `${fmtNum(Number(p.durationHours), 1)} hours` },
              { label: "Seats", value: `${seatsTaken} of ${p.capacity} taken` },
              ...(manage ? [{ label: "Cost", value: `${fmtMoney(Number(p.cost))} per participant${p.hrdfClaimable ? " · HRD Corp claimable" : ""}` }] : []),
              { label: "Mandatory", value: p.isMandatory ? "Yes" : "No" },
            ]}
          />
        </Section>
      </div>
      <Section title="Sessions" className="mb-4" contentClassName="px-0 py-0">
        {p.sessions.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Session</TableHead>
                <TableHead>When</TableHead>
                <TableHead>Location</TableHead>
                {manage && <TableHead className="pr-5 text-right">Attendance</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {p.sessions.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="pl-5 font-medium">{s.title}</TableCell>
                  <TableCell className="tabular">{fmtDateTime(s.startsAt)} – {fmtTime(s.endsAt)}</TableCell>
                  <TableCell>{s.location ?? "—"}</TableCell>
                  {manage && <TableCell className="pr-5 text-right tabular">{s.attendance.filter((a) => a.present).length}/{confirmed.length}</TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState title="No sessions scheduled" />
        )}
      </Section>
      <Section title={manage ? "Participants" : "Participants you can see"} description={manage ? undefined : "Yourself and your team members."} contentClassName="px-0 py-0">
        {p.enrollments.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Employee</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Enrolled</TableHead>
                {manage && p.sessions.map((s, i) => <TableHead key={s.id} className="text-center" title={s.title}>S{i + 1}</TableHead>)}
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Score</TableHead>
                <TableHead className="pr-5 text-right" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {p.enrollments.map((e) => {
                const name = `${e.employee.firstName} ${e.employee.lastName}`;
                const seat = !["CANCELLED", "WAITLISTED"].includes(e.status);
                return (
                  <TableRow key={e.id}>
                    <TableCell className="pl-5">
                      <span className="font-medium">{name}</span>
                      <span className="block text-xs text-muted-foreground">{e.employee.employeeNo}</span>
                    </TableCell>
                    <TableCell>{e.employee.department?.name ?? "—"}</TableCell>
                    <TableCell className="tabular">{fmtDate(e.enrolledAt.toISOString().slice(0, 10))}</TableCell>
                    {manage &&
                      p.sessions.map((s) => (
                        <TableCell key={s.id} className="text-center">
                          {seat ? <AttendanceCheckbox sessionId={s.id} enrollmentId={e.id} present={s.attendance.some((a) => a.enrollmentId === e.id && a.present)} label={`${name} attended ${s.title}`} /> : null}
                        </TableCell>
                      ))}
                    <TableCell><StatusBadge status={e.status} /></TableCell>
                    <TableCell className="text-right tabular">{e.score != null ? `${e.score}%` : "—"}</TableCell>
                    <TableCell className="pr-5 text-right">{manage && seat && <OutcomeDialog enrollmentId={e.id} name={name} />}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <EmptyState title="No participants yet" />
        )}
      </Section>
    </>
  );
}
