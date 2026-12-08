import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { requirePagePermission } from "@/server/auth/current";
import { myInterviews } from "@/server/services/recruitment";
import { EmptyState, PageHeader, Section, StatusBadge } from "@/components/app/ui-kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDateTime, humanize } from "@/lib/format";
import { FeedbackDialog } from "../forms";

export const metadata: Metadata = { title: "My interviews" };

export default async function MyInterviewsPage() {
  const ctx = await requirePagePermission("recruitment.feedback", "recruitment.view");
  const rows = await myInterviews(ctx);
  return (
    <>
      <PageHeader title="My interviews" description="Interviews where you are on the panel. Submit feedback after each interview." />
      <Section contentClassName="px-0 py-0">
        {rows.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Candidate</TableHead>
                <TableHead>Vacancy</TableHead>
                <TableHead>When</TableHead>
                <TableHead>Mode</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="pr-5 text-right">Feedback</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((iv) => (
                <TableRow key={iv.id}>
                  <TableCell className="pl-5">
                    <Link href={`/recruitment/applications/${iv.applicationId}`} className="font-medium text-primary hover:underline">
                      {iv.application.candidate.firstName} {iv.application.candidate.lastName}
                    </Link>
                  </TableCell>
                  <TableCell>{iv.application.vacancy.title}</TableCell>
                  <TableCell className="tabular">{fmtDateTime(iv.scheduledAt)}</TableCell>
                  <TableCell>{humanize(iv.mode)} · round {iv.round}</TableCell>
                  <TableCell><StatusBadge status={iv.status} /></TableCell>
                  <TableCell className="pr-5 text-right">{iv.status !== "CANCELLED" && <FeedbackDialog interviewId={iv.id} existing={iv.feedback.length > 0} />}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState icon={<CalendarClock />} title="No interviews assigned to you" />
        )}
      </Section>
    </>
  );
}
