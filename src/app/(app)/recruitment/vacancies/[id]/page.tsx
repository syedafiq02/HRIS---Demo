import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Star } from "lucide-react";
import { db } from "@/lib/db";
import { requirePagePermission, can } from "@/server/auth/current";
import { assertUuidParam } from "@/server/page";
import { orgOptions } from "@/server/services/organization";
import { DescriptionList, PageHeader, Section, StatusBadge } from "@/components/app/ui-kit";
import { fmtDate, fmtMoney, humanize, relativeTime } from "@/lib/format";
import { fromDbDate } from "@/lib/time";
import { CandidateDialog, VacancyDialog } from "../../forms";

export const metadata: Metadata = { title: "Vacancy" };
const COLUMNS = ["APPLIED", "SCREENING", "SHORTLISTED", "INTERVIEW", "OFFERED", "HIRED"] as const;

export default async function VacancyPage({ params }: PageProps<"/recruitment/vacancies/[id]">) {
  const id = assertUuidParam((await params).id);
  const ctx = await requirePagePermission("recruitment.view");
  const v = await db.jobVacancy.findUnique({
    where: { id },
    include: {
      department: { select: { name: true } },
      position: { select: { title: true } },
      hiringManager: { select: { firstName: true, lastName: true } },
      applications: { orderBy: { updatedAt: "desc" }, include: { candidate: { select: { firstName: true, lastName: true, currentTitle: true, yearsExperience: true } } } },
    },
  });
  if (!v) notFound();
  const canManage = can(ctx, "recruitment.manage");
  const org = canManage ? await orgOptions() : null;
  const closed = v.applications.filter((a) => a.stage === "REJECTED" || a.stage === "WITHDRAWN");

  return (
    <>
      <PageHeader
        title={v.title}
        back={{ href: "/recruitment", label: "Recruitment" }}
        description={
          <span className="flex items-center gap-2">
            {v.code} · {v.department.name} <StatusBadge status={v.status} />
          </span>
        }
        actions={
          org ? (
            <div className="flex gap-2">
              <VacancyDialog
                org={org}
                vacancy={{
                  id: v.id,
                  title: v.title,
                  departmentId: v.departmentId,
                  positionId: v.positionId,
                  hiringManagerId: v.hiringManagerId,
                  employmentType: v.employmentType,
                  location: v.location,
                  description: v.description,
                  requirements: v.requirements,
                  salaryMin: v.salaryMin ? Number(v.salaryMin) : "",
                  salaryMax: v.salaryMax ? Number(v.salaryMax) : "",
                  openings: v.openings,
                  closingDate: v.closingDate ? fromDbDate(v.closingDate) : "",
                  status: v.status,
                }}
              />
              {v.status === "OPEN" && <CandidateDialog vacancies={[{ value: v.id, label: v.title }]} vacancyId={v.id} />}
            </div>
          ) : undefined
        }
      />
      <div className="mb-4 overflow-x-auto pb-2">
        <div className="grid min-w-[960px] grid-cols-6 gap-3">
          {COLUMNS.map((stage) => {
            const apps = v.applications.filter((a) => a.stage === stage);
            return (
              <div key={stage} className="rounded-xl border bg-white/60">
                <div className="flex items-center justify-between border-b px-3 py-2">
                  <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{humanize(stage)}</span>
                  <span className="rounded-full bg-muted px-2 text-xs font-medium tabular">{apps.length}</span>
                </div>
                <ul className="space-y-2 p-2">
                  {apps.map((a) => (
                    <li key={a.id}>
                      <Link href={`/recruitment/applications/${a.id}`} className="block rounded-lg border bg-white p-2.5 shadow-xs hover:border-primary/50">
                        <p className="text-sm font-medium">
                          {a.candidate.firstName} {a.candidate.lastName}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">{a.candidate.currentTitle ?? "—"}{a.candidate.yearsExperience != null ? ` · ${a.candidate.yearsExperience} yrs` : ""}</p>
                        <p className="mt-1 flex items-center justify-between text-[0.7rem] text-muted-foreground">
                          <span>{relativeTime(a.updatedAt)}</span>
                          {a.rating && (
                            <span className="inline-flex items-center gap-0.5">
                              <Star className="size-3 fill-amber-400 text-amber-400" aria-hidden /> {a.rating}
                            </span>
                          )}
                        </p>
                      </Link>
                    </li>
                  ))}
                  {!apps.length && <li className="px-1 py-3 text-center text-xs text-muted-foreground">—</li>}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Role" className="lg:col-span-2">
          <p className="text-sm whitespace-pre-line">{v.description}</p>
          <p className="mt-4 mb-1 text-sm font-semibold">Requirements</p>
          <p className="text-sm whitespace-pre-line">{v.requirements}</p>
        </Section>
        <div className="space-y-4">
          <Section title="Details">
            <DescriptionList
              columns={1}
              items={[
                { label: "Position", value: v.position?.title ?? "—" },
                { label: "Hiring manager", value: v.hiringManager ? `${v.hiringManager.firstName} ${v.hiringManager.lastName}` : "—" },
                { label: "Type / location", value: `${humanize(v.employmentType)} · ${v.location}` },
                { label: "Openings", value: v.openings },
                { label: "Salary range", value: v.salaryMin && v.salaryMax ? `${fmtMoney(Number(v.salaryMin))} – ${fmtMoney(Number(v.salaryMax))}` : "—" },
                { label: "Posted", value: v.postedAt ? fmtDate(v.postedAt.toISOString().slice(0, 10)) : "Not posted" },
                { label: "Closing", value: v.closingDate ? fmtDate(fromDbDate(v.closingDate)) : "—" },
              ]}
            />
          </Section>
          {closed.length > 0 && (
            <Section title={`Not progressing (${closed.length})`}>
              <ul className="space-y-1.5 text-sm">
                {closed.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2">
                    <Link href={`/recruitment/applications/${a.id}`} className="truncate hover:underline">
                      {a.candidate.firstName} {a.candidate.lastName}
                    </Link>
                    <StatusBadge status={a.stage} />
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      </div>
    </>
  );
}
