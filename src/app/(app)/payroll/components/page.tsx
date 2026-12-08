import type { Metadata } from "next";
import { Check, Minus } from "lucide-react";
import { db } from "@/lib/db";
import { requirePagePermission, can } from "@/server/auth/current";
import { PageHeader, Section, StatusBadge } from "@/components/app/ui-kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { humanize } from "@/lib/format";
import { PayrollNav } from "../payroll-nav";
import { ComponentDialog } from "../forms";

export const metadata: Metadata = { title: "Salary components" };

const Flag = ({ on }: { on: boolean }) => (on ? <Check className="mx-auto size-4 text-green-600" aria-label="Yes" /> : <Minus className="mx-auto size-4 text-slate-300" aria-label="No" />);

export default async function ComponentsPage() {
  const ctx = await requirePagePermission("payroll.view");
  const comps = await db.salaryComponent.findMany({ orderBy: [{ type: "asc" }, { category: "asc" }, { code: "asc" }] });
  const canEdit = can(ctx, "payroll.configure");
  return (
    <>
      <PageHeader title="Payroll" description="Earnings and deductions and how each is treated for EPF, SOCSO, EIS and PCB." actions={canEdit ? <ComponentDialog /> : undefined} />
      <PayrollNav active="components" />
      <Section contentClassName="px-0 py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">Component</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-center">EPF</TableHead>
              <TableHead className="text-center">SOCSO</TableHead>
              <TableHead className="text-center">EIS</TableHead>
              <TableHead className="text-center">Taxable</TableHead>
              <TableHead className="text-center">Additional</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="pr-5 text-right" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {comps.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="pl-5">
                  <span className="font-medium">{c.name}</span>
                  <span className="block font-mono text-xs text-muted-foreground">{c.code}{c.isSystem ? " · system" : ""}</span>
                </TableCell>
                <TableCell>{humanize(c.type)}</TableCell>
                <TableCell>{humanize(c.category)}</TableCell>
                <TableCell><Flag on={c.epfApplicable} /></TableCell>
                <TableCell><Flag on={c.socsoApplicable} /></TableCell>
                <TableCell><Flag on={c.eisApplicable} /></TableCell>
                <TableCell><Flag on={c.taxable} /></TableCell>
                <TableCell><Flag on={c.isAdditionalRemuneration} /></TableCell>
                <TableCell><StatusBadge tone={c.isActive ? "success" : "neutral"} label={c.isActive ? "Active" : "Inactive"} /></TableCell>
                <TableCell className="pr-5 text-right">
                  {canEdit && !c.isSystem && (
                    <ComponentDialog
                      component={{ id: c.id, code: c.code, name: c.name, type: c.type, category: c.category, epfApplicable: c.epfApplicable, socsoApplicable: c.socsoApplicable, eisApplicable: c.eisApplicable, taxable: c.taxable, isAdditionalRemuneration: c.isAdditionalRemuneration, isActive: c.isActive, description: c.description ?? "" }}
                    />
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>
    </>
  );
}
