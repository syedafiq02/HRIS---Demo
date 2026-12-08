import type { Metadata } from "next";
import { requirePagePermission, can } from "@/server/auth/current";
import { listStatutoryRules } from "@/server/services/payroll";
import { PageHeader, Section, StatusBadge } from "@/components/app/ui-kit";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate } from "@/lib/format";
import { fromDbDate } from "@/lib/time";
import { PayrollNav } from "../payroll-nav";
import { RuleVersionDialog, VerifyRuleButton } from "../forms";

export const metadata: Metadata = { title: "Statutory rules" };

export default async function StatutoryPage() {
  const ctx = await requirePagePermission("payroll.view");
  const rules = await listStatutoryRules();
  const canEdit = can(ctx, "payroll.configure");
  return (
    <>
      <PageHeader title="Payroll" description="Versioned EPF, SOCSO, EIS and PCB parameters. Each payroll uses the version effective at the end of its period, and the version is recorded on every deduction line." />
      <PayrollNav active="statutory" />
      <Alert className="mb-4">
        <AlertTitle>Verification is your responsibility</AlertTitle>
        <AlertDescription>
          PeopleHub does not connect to KWSP, PERKESO or LHDN and does not file anything with them. Rates change by gazette. Check each version against the official publication and mark it verified before running live payroll.
        </AlertDescription>
      </Alert>
      <div className="space-y-4">
        {rules.map((r) => {
          const latest = r.versions[0];
          return (
            <Section key={r.id} title={`${r.code} — ${r.name}`} description={r.description ?? undefined} contentClassName="px-0 py-0" actions={canEdit && latest ? <RuleVersionDialog code={r.code as "EPF" | "SOCSO" | "EIS" | "PCB"} template={JSON.stringify(latest.parameters, null, 2)} /> : undefined}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Version</TableHead>
                    <TableHead>Effective</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="pr-5 text-right" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.versions.map((v) => (
                    <TableRow key={v.id}>
                      <TableCell className="pl-5">
                        <details>
                          <summary className="cursor-pointer font-medium">{v.version}</summary>
                          <pre className="mt-2 max-h-72 max-w-2xl overflow-auto rounded-md bg-muted p-3 text-xs">{JSON.stringify(v.parameters, null, 2)}</pre>
                          {v.notes && <p className="mt-1 max-w-2xl text-xs whitespace-normal text-muted-foreground">{v.notes}</p>}
                        </details>
                      </TableCell>
                      <TableCell className="tabular">
                        {fmtDate(fromDbDate(v.effectiveFrom))} – {v.effectiveTo ? fmtDate(fromDbDate(v.effectiveTo)) : "open"}
                      </TableCell>
                      <TableCell className="max-w-md text-xs whitespace-normal text-muted-foreground">{v.sourceReference ?? "—"}</TableCell>
                      <TableCell>{v.isVerified ? <StatusBadge tone="success" label="Verified" /> : <StatusBadge tone="warning" label="Unverified" />}</TableCell>
                      <TableCell className="pr-5 text-right">{canEdit && !v.isVerified && <VerifyRuleButton id={v.id} />}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Section>
          );
        })}
      </div>
    </>
  );
}
