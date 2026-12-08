import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FileDown, FileSpreadsheet } from "lucide-react";
import { db } from "@/lib/db";
import { requirePagePermission, can } from "@/server/auth/current";
import { loadOr404 } from "@/server/page";
import { parseFilters, REPORTS, runReport, type Column } from "@/server/services/reports";
import { orgOptions } from "@/server/services/organization";
import { managedEmployeeIds } from "@/server/auth/scope";
import { EmptyState, FilterBar, FilterField, NativeInput, NativeSelect, PageHeader, Section } from "@/components/app/ui-kit";
import { PrintButton } from "@/components/app/print-button";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate, fmtMoney, fmtMonth, fmtNum } from "@/lib/format";
import { flat } from "@/lib/search-params";

export async function generateMetadata({ params }: PageProps<"/reports/[key]">): Promise<Metadata> {
  const { key } = await params;
  const def = REPORTS.find((r) => r.key === key);
  return { title: def?.title ?? "Report" };
}

function fmtCell(v: string | number | null | undefined, c: Column) {
  if (v === null || v === undefined || v === "") return "—";
  switch (c.type) {
    case "money":
      return fmtMoney(Number(v));
    case "number":
      return fmtNum(Number(v), Number.isInteger(Number(v)) ? 0 : 2);
    case "percent":
      return `${fmtNum(Number(v), 1)}%`;
    case "date":
      return typeof v === "string" ? fmtDate(v) : String(v);
    default:
      return String(v);
  }
}
const numeric = (c: Column) => c.type === "money" || c.type === "number" || c.type === "percent";
const PAGE = 500;

export default async function ReportPage({ params, searchParams }: PageProps<"/reports/[key]">) {
  const { key } = await params;
  const def = REPORTS.find((r) => r.key === key);
  if (!def) notFound();
  const ctx = await requirePagePermission("reports.team", "reports.hr", "reports.payroll");
  const sp = flat(await searchParams);
  const f = parseFilters(sp);
  const result = await loadOr404(runReport(ctx, key, f));
  const needs = new Set(def.filters);
  const org = needs.has("department") || needs.has("employee") ? await orgOptions() : null;
  let employees = org?.employees ?? [];
  if (needs.has("employee") && !can(ctx, "reports.hr") && ctx.employeeId) {
    const team = new Set(await managedEmployeeIds(ctx.employeeId));
    employees = employees.filter((e) => team.has(e.value));
  }
  const periods = needs.has("period") ? await db.payrollPeriod.findMany({ orderBy: [{ year: "desc" }, { month: "desc" }], take: 24 }) : [];
  const cycles = needs.has("cycle") ? await db.performanceCycle.findMany({ orderBy: { startDate: "desc" } }) : [];
  const exportQuery = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && ["from", "to", "year", "departmentId", "employeeId", "periodId", "cycleId"].includes(k)) as [string, string][]).toString();
  const href = (format: string) => `/api/reports/${key}/export?format=${format}${exportQuery ? `&${exportQuery}` : ""}`;
  const shown = result.rows.slice(0, PAGE);

  return (
    <>
      <div className="no-print">
        <PageHeader
          title={result.title}
          back={{ href: "/reports", label: "Reports" }}
          description={def.description}
          actions={
            <div className="flex gap-2">
              <PrintButton />
              <Button asChild variant="outline">
                <a href={href("xlsx")}>
                  <FileSpreadsheet /> Excel
                </a>
              </Button>
              <Button asChild variant="outline">
                <a href={href("pdf")}>
                  <FileDown /> PDF
                </a>
              </Button>
            </div>
          }
        />
      </div>
      <Section contentClassName="px-0 py-0">
        <div className="no-print">
          <FilterBar action={`/reports/${key}`} resetHref={`/reports/${key}`}>
            {needs.has("range") && (
              <>
                <FilterField label="From"><NativeInput type="date" name="from" defaultValue={f.from} /></FilterField>
                <FilterField label="To"><NativeInput type="date" name="to" defaultValue={f.to} /></FilterField>
              </>
            )}
            {needs.has("year") && <FilterField label="Year"><NativeInput type="number" name="year" defaultValue={String(f.year)} className="w-28" /></FilterField>}
            {needs.has("period") && <FilterField label="Payroll period"><NativeSelect name="periodId" defaultValue={f.periodId} placeholder="Select…" options={periods.map((p) => ({ value: p.id, label: fmtMonth(p.year, p.month) }))} /></FilterField>}
            {needs.has("cycle") && <FilterField label="Review cycle"><NativeSelect name="cycleId" defaultValue={f.cycleId} placeholder="Select…" options={cycles.map((c) => ({ value: c.id, label: c.name }))} /></FilterField>}
            {needs.has("department") && org && can(ctx, "reports.hr") && <FilterField label="Department"><NativeSelect name="departmentId" defaultValue={f.departmentId} options={org.departments} /></FilterField>}
            {needs.has("employee") && <FilterField label="Employee"><NativeSelect name="employeeId" defaultValue={f.employeeId} options={employees} /></FilterField>}
          </FilterBar>
        </div>
        <div className="border-b px-5 py-3">
          <p className="hidden text-lg font-semibold print:block">{result.title}</p>
          <p className="text-sm text-muted-foreground">{result.subtitle} · {result.rows.length} row(s)</p>
        </div>
        {result.columns.length && result.rows.length ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  {result.columns.map((c, i) => (
                    <TableHead key={c.key} className={`${numeric(c) ? "text-right" : ""} ${i === 0 ? "pl-5" : ""} ${i === result.columns.length - 1 ? "pr-5" : ""} whitespace-nowrap`}>{c.label}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((row, ri) => (
                  <TableRow key={ri}>
                    {result.columns.map((c, i) => (
                      <TableCell key={c.key} className={`${numeric(c) ? "text-right tabular" : ""} ${i === 0 ? "pl-5" : ""} ${i === result.columns.length - 1 ? "pr-5" : ""} whitespace-nowrap`}>{fmtCell(row[c.key], c)}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
              {result.totals && (
                <TableFooter>
                  <TableRow>
                    {result.columns.map((c, i) => (
                      <TableCell key={c.key} className={`${numeric(c) ? "text-right tabular" : ""} ${i === 0 ? "pl-5" : ""} font-semibold whitespace-nowrap`}>{i === 0 ? "Total" : result.totals![c.key] !== undefined ? fmtCell(result.totals![c.key], c) : ""}</TableCell>
                    ))}
                  </TableRow>
                </TableFooter>
              )}
            </Table>
            {result.rows.length > PAGE && <p className="px-5 py-3 text-sm text-muted-foreground">Showing the first {PAGE} rows. Export to Excel for the full report.</p>}
          </div>
        ) : (
          <EmptyState title={result.columns.length ? "No data for these filters" : result.subtitle} />
        )}
      </Section>
    </>
  );
}
