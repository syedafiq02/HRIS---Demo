import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getCurrentAuth } from "@/server/auth/current";
import { parseFilters, REPORTS, runReport } from "@/server/services/reports";
import { getCompany } from "@/server/services/settings";
import { reportToPdf, reportToXlsx } from "@/server/export/report";
import { audit } from "@/server/audit";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import { fmtDateTime } from "@/lib/format";

/** Report export. Same authorisation and scoping as the on-screen report; every export is audit-logged. */
export async function GET(req: NextRequest, { params }: RouteContext<"/api/reports/[key]/export">) {
  const { key } = await params;
  const ctx = await getCurrentAuth();
  if (!ctx) return new Response("Unauthorised", { status: 401 });
  const def = REPORTS.find((r) => r.key === key);
  if (!def) return new Response("Not found", { status: 404 });
  const format = req.nextUrl.searchParams.get("format") === "pdf" ? "pdf" : "xlsx";
  const sp = Object.fromEntries([...req.nextUrl.searchParams.entries()].filter(([k]) => ["from", "to", "year", "departmentId", "employeeId", "periodId", "cycleId"].includes(k)));
  try {
    const result = await runReport(ctx, key, parseFilters(sp));
    const company = await getCompany();
    const meta = { company: company.legalName ?? company.name, generatedBy: ctx.name, generatedAt: fmtDateTime(new Date()) };
    const bytes = format === "pdf" ? await reportToPdf(result, meta) : await reportToXlsx(result, meta);
    await audit(db, ctx, { category: def.sensitive ? "SECURITY" : "DATA", action: "REPORT_EXPORTED", entityType: "Report", entityId: key, summary: `Exported ${def.title} (${format.toUpperCase()}, ${result.rows.length} rows)` });
    const file = `${key}-${new Date().toISOString().slice(0, 10)}.${format}`;
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${file}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    if (err instanceof ForbiddenError) return new Response("Forbidden", { status: 403 });
    if (err instanceof NotFoundError) return new Response("Not found", { status: 404 });
    console.error("[report-export] failed", (err as Error)?.message);
    return new Response("Unable to export report", { status: 500 });
  }
}
