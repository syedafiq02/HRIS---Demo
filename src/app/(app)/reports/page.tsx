import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3, Lock } from "lucide-react";
import { requirePagePermission } from "@/server/auth/current";
import { visibleReports } from "@/server/services/reports";
import { PageHeader } from "@/components/app/ui-kit";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage() {
  const ctx = await requirePagePermission("reports.team", "reports.hr", "reports.payroll");
  const reports = visibleReports(ctx);
  const groups = [...new Set(reports.map((r) => r.group))];
  return (
    <>
      <PageHeader title="Reports" description="Every report can be filtered, printed and exported to Excel or PDF. Exports are recorded in the audit log." />
      <div className="space-y-6">
        {groups.map((g) => (
          <section key={g}>
            <h2 className="mb-2 text-sm font-semibold tracking-wide text-muted-foreground uppercase">{g}</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {reports
                .filter((r) => r.group === g)
                .map((r) => (
                  <Link key={r.key} href={`/reports/${r.key}`} className="group rounded-xl border bg-white p-4 shadow-xs transition-colors hover:border-primary/50">
                    <p className="flex items-center gap-2 font-medium group-hover:text-primary">
                      <BarChart3 className="size-4 text-muted-foreground" aria-hidden />
                      {r.title}
                      {r.sensitive && <Lock className="ml-auto size-3.5 text-amber-600" aria-label="Sensitive" />}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">{r.description}</p>
                  </Link>
                ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
