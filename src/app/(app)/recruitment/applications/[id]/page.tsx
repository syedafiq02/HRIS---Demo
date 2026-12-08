import type { Metadata } from "next";
import Link from "next/link";
import { FileText, Star } from "lucide-react";
import { db } from "@/lib/db";
import { requireAuth, can } from "@/server/auth/current";
import { assertUuidParam, loadOr404 } from "@/server/page";
import { getApplication } from "@/server/services/recruitment";
import { orgOptions } from "@/server/services/organization";
import { userIdsWithPermission } from "@/server/notify";
import { DescriptionList, EmptyState, PageHeader, Section, StatusBadge } from "@/components/app/ui-kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate, fmtDateTime, fmtMoney, humanize } from "@/lib/format";
import { fromDbDate } from "@/lib/time";
import { ApplyDialog, FeedbackDialog, HireDialog, InterviewDialog, InterviewStatusButtons, OfferDialog, OfferStatusButtons, StageDialog } from "../../forms";

export const metadata: Metadata = { title: "Application" };

export default async function ApplicationPage({ params }: PageProps<"/recruitment/applications/[id]">) {
  const id = assertUuidParam((await params).id);
  const ctx = await requireAuth();
  const app = await loadOr404(getApplication(ctx, id));
  const c = app.candidate;
  const canManage = can(ctx, "recruitment.manage");
  const canSeeAll = can(ctx, "recruitment.view");
  const open = !["HIRED", "WITHDRAWN"].includes(app.stage);
  const acceptedOffer = app.offers.find((o) => o.status === "ACCEPTED");

  let interviewers: { value: string; label: string }[] = [];
  let org: Awaited<ReturnType<typeof orgOptions>> | null = null;
  let otherVacancies: { value: string; label: string }[] = [];
  if (canManage) {
    const ids = [...new Set([...(await userIdsWithPermission(db, "recruitment.feedback")), ...(await userIdsWithPermission(db, "recruitment.manage"))])];
    const users = await db.user.findMany({ where: { id: { in: ids } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
    interviewers = users.map((u) => ({ value: u.id, label: u.name }));
    org = await orgOptions();
    const applied = await db.application.findMany({ where: { candidateId: c.id }, select: { vacancyId: true } });
    const vs = await db.jobVacancy.findMany({ where: { status: "OPEN", id: { notIn: applied.map((a) => a.vacancyId) } }, select: { id: true, title: true, code: true } });
    otherVacancies = vs.map((v) => ({ value: v.id, label: `${v.title} (${v.code})` }));
  }

  return (
    <>
      <PageHeader
        title={`${c.firstName} ${c.lastName}`}
        back={canSeeAll ? { href: `/recruitment/vacancies/${app.vacancyId}`, label: app.vacancy.title } : { href: "/recruitment/interviews", label: "My interviews" }}
        description={
          <span className="flex items-center gap-2">
            Applied for {app.vacancy.title} ({app.vacancy.code}) <StatusBadge status={app.stage} />
          </span>
        }
        actions={
          canManage ? (
            <div className="flex flex-wrap gap-2">
              {open && <StageDialog applicationId={app.id} stage={app.stage} />}
              {["SHORTLISTED", "INTERVIEW"].includes(app.stage) && <InterviewDialog applicationId={app.id} interviewers={interviewers} round={app.interviews.length + 1} />}
              {["INTERVIEW", "OFFERED"].includes(app.stage) && !app.offers.some((o) => ["DRAFT", "SENT", "ACCEPTED"].includes(o.status)) && <OfferDialog applicationId={app.id} title={app.vacancy.position?.title ?? app.vacancy.title} />}
              {app.stage === "OFFERED" && acceptedOffer && org && <HireDialog applicationId={app.id} email={c.email} org={org} />}
              {otherVacancies.length > 0 && <ApplyDialog candidateId={c.id} vacancies={otherVacancies} />}
            </div>
          ) : undefined
        }
      />
      {app.hiredEmployee && (
        <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-900">
          Hired as{" "}
          <Link href={`/employees/${app.hiredEmployee.id}`} className="font-medium underline">
            {app.hiredEmployee.employeeNo}
          </Link>
          .
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Section title="Interviews" contentClassName="px-0 py-0">
            {app.interviews.length ? (
              <ul className="divide-y">
                {app.interviews.map((iv) => {
                  const mine = iv.interviewers.some((p) => p.user.id === ctx.userId);
                  const myFb = iv.feedback.find((f) => f.interviewerId === ctx.userId);
                  const visibleFb = canSeeAll ? iv.feedback : iv.feedback.filter((f) => f.interviewerId === ctx.userId);
                  return (
                    <li key={iv.id} className="px-5 py-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-medium">
                            Round {iv.round} · {humanize(iv.mode)} <StatusBadge status={iv.status} className="ml-1" />
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {fmtDateTime(iv.scheduledAt)} · {iv.durationMinutes} min{iv.location ? ` · ${iv.location}` : ""}
                          </p>
                          <p className="text-sm text-muted-foreground">Panel: {iv.interviewers.map((p) => p.user.name).join(", ")}</p>
                        </div>
                        <div className="flex gap-1">
                          {mine && iv.status !== "CANCELLED" && <FeedbackDialog interviewId={iv.id} existing={!!myFb} />}
                          {canManage && iv.status === "SCHEDULED" && <InterviewStatusButtons id={iv.id} />}
                        </div>
                      </div>
                      {visibleFb.length > 0 && (
                        <div className="mt-3 grid gap-2 sm:grid-cols-2">
                          {visibleFb.map((f) => (
                            <div key={f.id} className="rounded-lg border bg-muted/30 p-3 text-sm">
                              <p className="flex items-center justify-between font-medium">
                                {f.interviewer.name}
                                <span className="inline-flex items-center gap-1 text-xs">
                                  <Star className="size-3 fill-amber-400 text-amber-400" aria-hidden /> {f.rating}/5 · {humanize(f.recommendation)}
                                </span>
                              </p>
                              {f.strengths && <p className="mt-1"><span className="text-muted-foreground">Strengths: </span>{f.strengths}</p>}
                              {f.concerns && <p className="mt-1"><span className="text-muted-foreground">Concerns: </span>{f.concerns}</p>}
                              {f.comments && <p className="mt-1 text-muted-foreground">{f.comments}</p>}
                            </div>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState title="No interviews yet" description={canManage ? "Shortlist the candidate, then schedule an interview." : undefined} />
            )}
          </Section>
          {canSeeAll && (
            <Section title="Offers" contentClassName="px-0 py-0">
              {app.offers.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-5">Position</TableHead>
                      <TableHead className="text-right">Salary</TableHead>
                      <TableHead>Start</TableHead>
                      <TableHead>Valid until</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="pr-5 text-right" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {app.offers.map((o) => (
                      <TableRow key={o.id}>
                        <TableCell className="pl-5 font-medium">{o.positionTitle}</TableCell>
                        <TableCell className="text-right tabular">{fmtMoney(Number(o.offeredSalary))}</TableCell>
                        <TableCell className="tabular">{fmtDate(fromDbDate(o.startDate))}</TableCell>
                        <TableCell className="tabular">{fmtDate(fromDbDate(o.expiryDate))}</TableCell>
                        <TableCell><StatusBadge status={o.status} /></TableCell>
                        <TableCell className="pr-5 text-right">{canManage && <OfferStatusButtons id={o.id} status={o.status} />}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <EmptyState title="No offers" />
              )}
            </Section>
          )}
        </div>
        <div className="space-y-4">
          <Section title="Candidate">
            <DescriptionList
              columns={1}
              items={[
                { label: "Email", value: c.email },
                { label: "Phone", value: c.phone ?? "—" },
                { label: "Current role", value: [c.currentTitle, c.currentCompany].filter(Boolean).join(" at ") || "—" },
                { label: "Experience", value: c.yearsExperience != null ? `${c.yearsExperience} years` : "—" },
                ...(canSeeAll ? [{ label: "Expected salary", value: c.expectedSalary ? fmtMoney(Number(c.expectedSalary)) : "—" }, { label: "Source", value: c.source ?? "—" }] : []),
                {
                  label: "Résumé",
                  value: c.resume ? (
                    <a href={`/api/files/${c.resume.id}`} className="inline-flex items-center gap-1 text-primary hover:underline">
                      <FileText className="size-4" /> {c.resume.originalName}
                    </a>
                  ) : (
                    "Not uploaded"
                  ),
                },
              ]}
            />
            {canSeeAll && c.notes && <p className="mt-3 rounded-md bg-muted/50 p-3 text-sm">{c.notes}</p>}
          </Section>
          {canSeeAll && (
            <Section title="Timeline">
              <ol className="relative space-y-3 border-l pl-4">
                {app.events.map((e) => (
                  <li key={e.id} className="relative text-sm">
                    <span className="absolute top-1 -left-[1.4rem] size-3 rounded-full border-2 border-white bg-primary" aria-hidden />
                    <p className="font-medium">{e.fromStage ? `${humanize(e.fromStage)} → ${humanize(e.toStage)}` : humanize(e.toStage)}</p>
                    {e.note && <p className="text-muted-foreground">{e.note}</p>}
                    <p className="text-xs text-muted-foreground">{fmtDateTime(e.createdAt)}</p>
                  </li>
                ))}
              </ol>
            </Section>
          )}
        </div>
      </div>
    </>
  );
}
