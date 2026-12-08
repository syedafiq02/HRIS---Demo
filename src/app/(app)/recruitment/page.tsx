import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Briefcase } from "lucide-react";
import { db } from "@/lib/db";
import { requirePagePermission, can } from "@/server/auth/current";
import { listVacancies, recruitmentStats } from "@/server/services/recruitment";
import { orgOptions } from "@/server/services/organization";
import { EmptyState, FilterBar, FilterField, NativeInput, NativeSelect, PageHeader, Section, StatCard, StatusBadge } from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { STAGES, VACANCY_STATUSES } from "@/lib/validation/recruitment";
import { fmtDate, fmtInt, fmtMoney, humanize } from "@/lib/format";
import { sp, spEnum } from "@/lib/search-params";
import { fromDbDate } from "@/lib/time";
import { CandidateDialog, VacancyDialog } from "./forms";

export const metadata: Metadata = { title: "Recruitment" };
const ACTIVE_STAGES = ["APPLIED", "SCREENING", "SHORTLISTED", "INTERVIEW", "OFFERED"] as const;

export default async function RecruitmentPage({ searchParams }: PageProps<"/recruitment">) {
  const ctx = await requirePagePermission("recruitment.view", "recruitment.feedback");
  if (!can(ctx, "recruitment.view")) redirect("/recruitment/interviews");
  const params = await searchParams;
  const f = { status: spEnum(params, "status", VACANCY_STATUSES), q: sp(params, "q") };
  const [vacancies, stats, myIv] = await Promise.all([listVacancies(f), recruitmentStats(), db.interviewInterviewer.count({ where: { userId: ctx.userId, interview: { status: "SCHEDULED" } } })]);
  const canManage = can(ctx, "recruitment.manage");
  const org = canManage ? await orgOptions() : null;
  const openOptions = vacancies.filter((v) => v.status === "OPEN").map((v) => ({ value: v.id, label: `${v.title} (${v.code})` }));
  const inPipeline = ACTIVE_STAGES.reduce((a, s) => a + (stats.byStage[s] ?? 0), 0);

  return (
    <>
      <PageHeader
        title="Recruitment"
        description="Vacancies, candidate pipeline, interviews and offers."
        actions={
          <div className="flex gap-2">
            <Button asChild variant="outline">
              <Link href="/recruitment/interviews">My interviews{myIv ? ` (${myIv})` : ""}</Link>
            </Button>
            {org && <CandidateDialog vacancies={openOptions} />}
            {org && <VacancyDialog org={org} />}
          </div>
        }
      />
      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Open vacancies" value={fmtInt(stats.openVacancies)} tone="blue" />
        <StatCard label="Candidates in pipeline" value={fmtInt(inPipeline)} />
        <StatCard label="At offer stage" value={fmtInt(stats.byStage.OFFERED ?? 0)} tone="warning" />
        <StatCard label="Hired this year" value={fmtInt(stats.hiredThisYear)} tone="success" />
      </div>
      <Section contentClassName="px-0 py-0" title="Vacancies">
        <FilterBar action="/recruitment" resetHref="/recruitment">
          <FilterField label="Search">
            <NativeInput name="q" defaultValue={f.q} placeholder="Job title" />
          </FilterField>
          <FilterField label="Status">
            <NativeSelect name="status" defaultValue={f.status} options={VACANCY_STATUSES.map((s) => ({ value: s, label: humanize(s) }))} />
          </FilterField>
        </FilterBar>
        {vacancies.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Vacancy</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Hiring manager</TableHead>
                <TableHead>Salary range</TableHead>
                <TableHead>Closing</TableHead>
                <TableHead>Pipeline</TableHead>
                <TableHead className="pr-5">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {vacancies.map((v) => {
                const counts = Object.fromEntries(STAGES.map((s) => [s, v.applications.filter((a) => a.stage === s).length]));
                const active = ACTIVE_STAGES.reduce((a, s) => a + counts[s], 0);
                return (
                  <TableRow key={v.id}>
                    <TableCell className="pl-5">
                      <Link href={`/recruitment/vacancies/${v.id}`} className="font-medium text-primary hover:underline">
                        {v.title}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {v.code} · {humanize(v.employmentType)} · {v.openings} opening(s)
                      </span>
                    </TableCell>
                    <TableCell>{v.department.name}</TableCell>
                    <TableCell>{v.hiringManager ? `${v.hiringManager.firstName} ${v.hiringManager.lastName}` : "—"}</TableCell>
                    <TableCell className="tabular">{v.salaryMin && v.salaryMax ? `${fmtMoney(Number(v.salaryMin))} – ${fmtMoney(Number(v.salaryMax))}` : "—"}</TableCell>
                    <TableCell className="tabular">{v.closingDate ? fmtDate(fromDbDate(v.closingDate)) : "—"}</TableCell>
                    <TableCell className="text-sm">
                      {v._count.applications ? (
                        <span>
                          <strong className="tabular">{active}</strong> active · {counts.HIRED} hired · {counts.REJECTED} rejected
                        </span>
                      ) : (
                        <span className="text-muted-foreground">No applicants</span>
                      )}
                    </TableCell>
                    <TableCell className="pr-5">
                      <StatusBadge status={v.status} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <EmptyState icon={<Briefcase />} title="No vacancies" description={canManage ? "Create a vacancy to start recruiting." : undefined} />
        )}
      </Section>
    </>
  );
}
