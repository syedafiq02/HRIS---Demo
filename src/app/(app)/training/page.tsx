import type { Metadata } from "next";
import Link from "next/link";
import { Award, GraduationCap } from "lucide-react";
import { db } from "@/lib/db";
import { requirePagePermission, can } from "@/server/auth/current";
import { listProgrammes, myTraining } from "@/server/services/training";
import { EmptyState, PageHeader, Section, StatCard, StatusBadge } from "@/components/app/ui-kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fmtDate, fmtMoney, fmtNum, humanize } from "@/lib/format";
import { spEnum } from "@/lib/search-params";
import { fromDbDate, todayISO } from "@/lib/time";
import { CancelEnrollmentButton, CertificateDialog, ProgrammeDialog, RegisterButton } from "./forms";

export const metadata: Metadata = { title: "Training" };
const TABS = ["catalogue", "mine"] as const;

export default async function TrainingPage({ searchParams }: PageProps<"/training">) {
  const ctx = await requirePagePermission("training.self", "training.manage", "training.view.team");
  const tab = spEnum(await searchParams, "tab", TABS) ?? "catalogue";
  const manage = can(ctx, "training.manage");
  const [programmes, mine, categories] = await Promise.all([listProgrammes(manage ? {} : {}), myTraining(ctx), manage ? db.trainingCategory.findMany({ orderBy: { name: "asc" } }) : Promise.resolve([])]);
  const visible = manage ? programmes : programmes.filter((p) => p.status !== "PLANNED" && p.status !== "CANCELLED");
  const myByProgramme = new Map(mine.enrollments.map((e) => [e.programmeId, e]));
  const year = todayISO().slice(0, 4);
  const hours = mine.enrollments.filter((e) => e.status === "COMPLETED" && fromDbDate(e.programme.endDate).startsWith(year)).reduce((a, e) => a + Number(e.programme.durationHours), 0);
  const upcoming = mine.enrollments.filter((e) => e.status === "REGISTERED" && fromDbDate(e.programme.startDate) >= todayISO()).length;

  return (
    <>
      <PageHeader title="Training" description="Programme catalogue, your enrolments, certificates and skills." actions={manage ? <ProgrammeDialog categories={categories.map((c) => ({ value: c.id, label: c.name }))} /> : undefined} />
      {ctx.employeeId && (
        <div className="mb-4 grid gap-4 sm:grid-cols-3">
          <StatCard label={`Training hours ${year}`} value={fmtNum(hours, 1)} tone="blue" />
          <StatCard label="Upcoming programmes" value={upcoming} />
          <StatCard label="Certificates" value={mine.certificates.length} tone="success" />
        </div>
      )}
      <Tabs value={tab} className="mb-4">
        <TabsList>
          <TabsTrigger value="catalogue" asChild><Link href="/training?tab=catalogue">{manage ? "All programmes" : "Catalogue"}</Link></TabsTrigger>
          {ctx.employeeId && <TabsTrigger value="mine" asChild><Link href="/training?tab=mine">My training</Link></TabsTrigger>}
        </TabsList>
      </Tabs>

      {tab === "catalogue" && (
        <Section contentClassName="px-0 py-0">
          {visible.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Programme</TableHead>
                  <TableHead>Dates</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead className="text-right">Hours</TableHead>
                  <TableHead className="text-right">Seats</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="pr-5 text-right" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((p) => {
                  const my = myByProgramme.get(p.id);
                  const full = p.seatsTaken >= p.capacity;
                  const canRegister = can(ctx, "training.self") && !!ctx.employeeId && p.status === "OPEN" && fromDbDate(p.startDate) >= todayISO() && (!my || my.status === "CANCELLED");
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="pl-5">
                        <Link href={`/training/${p.id}`} className="font-medium text-primary hover:underline">{p.title}</Link>
                        <span className="block text-xs text-muted-foreground">
                          {p.code} · {p.category.name}
                          {p.isMandatory ? " · mandatory" : ""}
                          {manage ? ` · ${fmtMoney(Number(p.cost))}/pax` : ""}
                        </span>
                      </TableCell>
                      <TableCell className="tabular">{fmtDate(fromDbDate(p.startDate))}{p.endDate.getTime() !== p.startDate.getTime() ? ` – ${fmtDate(fromDbDate(p.endDate))}` : ""}</TableCell>
                      <TableCell>{humanize(p.mode)}</TableCell>
                      <TableCell className="text-right tabular">{fmtNum(Number(p.durationHours), 1)}</TableCell>
                      <TableCell className="text-right tabular">
                        {p.seatsTaken}/{p.capacity}
                        {p.waitlisted ? <span className="block text-xs text-amber-700">+{p.waitlisted} waitlisted</span> : null}
                      </TableCell>
                      <TableCell><StatusBadge status={p.status} /></TableCell>
                      <TableCell className="pr-5 text-right">
                        {my && my.status !== "CANCELLED" ? <StatusBadge status={my.status} /> : canRegister ? <RegisterButton id={p.id} full={full} /> : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : (
            <EmptyState icon={<GraduationCap />} title="No programmes available" />
          )}
        </Section>
      )}

      {tab === "mine" && ctx.employeeId && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Section title="My enrolments" className="lg:col-span-2" contentClassName="px-0 py-0">
            {mine.enrollments.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Programme</TableHead>
                    <TableHead>Dates</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Score</TableHead>
                    <TableHead className="pr-5 text-right" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {mine.enrollments.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="pl-5">
                        <Link href={`/training/${e.programmeId}`} className="font-medium text-primary hover:underline">{e.programme.title}</Link>
                        <span className="block text-xs text-muted-foreground">{e.programme.category.name}</span>
                      </TableCell>
                      <TableCell className="tabular">{fmtDate(fromDbDate(e.programme.startDate))}</TableCell>
                      <TableCell><StatusBadge status={e.status} /></TableCell>
                      <TableCell className="text-right tabular">{e.score != null ? `${e.score}%` : "—"}</TableCell>
                      <TableCell className="pr-5 text-right">{["REGISTERED", "WAITLISTED"].includes(e.status) && fromDbDate(e.programme.startDate) >= todayISO() && <CancelEnrollmentButton id={e.id} />}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <EmptyState title="No enrolments yet" description="Browse the catalogue to register." />
            )}
          </Section>
          <div className="space-y-4">
            <Section title="Certificates" actions={<CertificateDialog employeeId={ctx.employeeId} />}>
              {mine.certificates.length ? (
                <ul className="space-y-3">
                  {mine.certificates.map((c) => {
                    const expired = c.expiryDate && fromDbDate(c.expiryDate) < todayISO();
                    return (
                      <li key={c.id} className="flex items-start gap-3 text-sm">
                        <Award className="mt-0.5 size-4 shrink-0 text-amber-500" aria-hidden />
                        <div>
                          <p className="font-medium">{c.fileId ? <a className="hover:underline" href={`/api/files/${c.fileId}`}>{c.title}</a> : c.title}</p>
                          <p className="text-xs text-muted-foreground">
                            {c.issuer} · {fmtDate(fromDbDate(c.issuedDate))}
                            {c.expiryDate && <span className={expired ? "text-red-600" : ""}> · {expired ? "expired" : "expires"} {fmtDate(fromDbDate(c.expiryDate))}</span>}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No certificates recorded.</p>
              )}
            </Section>
            <Section title="Skills">
              {mine.skills.length ? (
                <ul className="space-y-2">
                  {mine.skills.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-2 text-sm">
                      <span>{s.skill}</span>
                      <span className="flex gap-0.5" aria-label={`Level ${s.level} of 5`}>
                        {[1, 2, 3, 4, 5].map((n) => <span key={n} className={`h-1.5 w-4 rounded-full ${n <= s.level ? "bg-[#257de0]" : "bg-slate-200"}`} />)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Skills are added as you complete training.</p>
              )}
            </Section>
          </div>
        </div>
      )}
    </>
  );
}
