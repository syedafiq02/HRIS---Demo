import "server-only";
import ExcelJS from "exceljs";
import type { ReportResult } from "@/server/services/reports";
import { fmtDate, fmtMoney } from "@/lib/format";
import { PdfWriter } from "@/server/pdf/pdf";

function cellText(v: string | number | null | undefined, type?: string): string {
  if (v === null || v === undefined || v === "") return "";
  if (type === "money") return fmtMoney(Number(v)).replace("RM", "").trim();
  if (type === "percent") return `${Number(v).toFixed(1)}%`;
  if (type === "date" && typeof v === "string") return fmtDate(v);
  if (type === "number") return String(Math.round(Number(v) * 100) / 100);
  return String(v);
}

/** Excel workbook: typed cells (numbers stay numbers), frozen header, totals row, metadata block. */
export async function reportToXlsx(r: ReportResult, meta: { company: string; generatedBy: string; generatedAt: string }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "TTR PeopleHub";
  wb.created = new Date();
  const ws = wb.addWorksheet(r.title.slice(0, 31).replace(/[\/?*[\]:]/g, "-"));
  ws.addRow([meta.company]).font = { bold: true, size: 13 };
  ws.addRow([r.title]).font = { bold: true, size: 12 };
  ws.addRow([r.subtitle]).font = { italic: true, color: { argb: "FF64748B" } };
  ws.addRow([`Generated ${meta.generatedAt} by ${meta.generatedBy} — confidential`]).font = { size: 9, color: { argb: "FF64748B" } };
  ws.addRow([]);
  const header = ws.addRow(r.columns.map((c) => c.label));
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF142B45" } }));
  const headerRow = header.number;
  for (const row of r.rows) {
    ws.addRow(
      r.columns.map((c) => {
        const v = row[c.key];
        if (v === null || v === undefined) return null;
        if (c.type === "money" || c.type === "number") return Number(v);
        if (c.type === "percent") return Number(v) / 100;
        if (c.type === "date" && typeof v === "string") return new Date(`${v}T00:00:00Z`);
        return String(v);
      }),
    );
  }
  if (r.totals) {
    const t = ws.addRow(r.columns.map((c, i) => (i === 0 ? "Total" : r.totals![c.key] ?? null)));
    t.font = { bold: true };
    t.eachCell((c) => (c.border = { top: { style: "thin" } }));
  }
  r.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    if (c.type === "money") col.numFmt = "#,##0.00";
    if (c.type === "percent") col.numFmt = "0.0%";
    if (c.type === "date") col.numFmt = "dd mmm yyyy";
    const longest = Math.max(c.label.length, ...r.rows.slice(0, 200).map((row) => cellText(row[c.key], c.type).length));
    col.width = Math.min(40, Math.max(9, longest + 2));
  });
  ws.views = [{ state: "frozen", ySplit: headerRow }];
  ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow, column: r.columns.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function reportToPdf(r: ReportResult, meta: { company: string; generatedBy: string; generatedAt: string }) {
  const w = await PdfWriter.create(r.columns.length > 6);
  w.text(meta.company, { size: 9, bold: true });
  w.text(r.title, { size: 15, bold: true });
  w.text(r.subtitle, { size: 8 });
  w.gap(6);
  const widths = r.columns.map((c) => (c.key === "name" ? 2.2 : c.type === "money" || c.type === "number" || c.type === "percent" ? 1 : 1.3));
  const rows = r.rows.map((row) => r.columns.map((c) => cellText(row[c.key], c.type)));
  const footer = r.totals ? r.columns.map((c, i) => (i === 0 ? "Total" : r.totals![c.key] !== undefined ? cellText(r.totals![c.key], c.type) : "")) : undefined;
  if (rows.length) w.table(r.columns.map((c, i) => ({ label: c.label, width: widths[i], align: c.type && c.type !== "text" && c.type !== "date" ? "right" : "left" })), rows, { size: r.columns.length > 10 ? 6.5 : 7.5, footer });
  else w.text("No data for the selected filters.", { size: 9 });
  w.footerOnAllPages(`${meta.company} · ${r.title} · generated ${meta.generatedAt} by ${meta.generatedBy} · Confidential`);
  return w.bytes();
}
