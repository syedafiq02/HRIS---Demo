import "server-only";
import { fmtDate, fmtMoney, fmtMonth } from "@/lib/format";
import { fromDbDate } from "@/lib/time";
import { payslipLines, type PayslipSnap } from "@/components/app/payslip";
import type { getPayslipDetail } from "@/server/services/payroll";
import type { getCompany } from "@/server/services/settings";
import { PDF_COLORS, PdfWriter } from "./pdf";

export async function renderPayslipPdf(item: Awaited<ReturnType<typeof getPayslipDetail>>, company: Awaited<ReturnType<typeof getCompany>>) {
  const w = await PdfWriter.create();
  const s = item.snapshot as PayslipSnap;
  const p = item.run.period;
  const l = payslipLines(item);
  const half = w.contentWidth / 2;

  // Header
  const top = w.y;
  w.text(company.legalName ?? company.name, { size: 14, bold: true, width: half });
  if (company.registrationNo) w.text(`Company No. ${company.registrationNo}`, { size: 8, color: PDF_COLORS.MUTED, width: half });
  w.text([company.addressLine1, company.addressLine2, [company.postcode, company.city].filter(Boolean).join(" "), company.state].filter(Boolean).join(", "), { size: 8, color: PDF_COLORS.MUTED, width: half });
  const after = w.y;
  w.y = top;
  w.text(item.run.type === "REVERSAL" ? "PAYSLIP REVERSAL" : "PAYSLIP", { size: 16, bold: true, align: "right" });
  w.text(fmtMonth(p.year, p.month), { size: 10, align: "right" });
  if (item.payslip) w.text(item.payslip.payslipNo, { size: 8, color: PDF_COLORS.MUTED, align: "right" });
  w.y = Math.min(after, w.y) - 4;
  w.rule(PDF_COLORS.NAVY, 1.5);

  // Employee block (two columns)
  const pairs: [string, string][] = [
    ["Name", s.name],
    ["Employee no.", s.employeeNo],
    ["Department", s.department ?? "-"],
    ["Position", s.position ?? "-"],
    ["MyKad / passport", s.icLast4 ? `****${s.icLast4}` : "-"],
    ["Pay date", fmtDate(fromDbDate(p.payDate))],
    ["EPF no.", s.epfNumber ?? "-"],
    ["SOCSO no.", s.socsoNumber ?? "-"],
    ["Tax no.", s.taxNumberLast4 ? `****${s.taxNumberLast4}` : "-"],
    ["Bank", s.bank ?? "-"],
  ];
  for (let i = 0; i < pairs.length; i += 2) {
    for (let j = 0; j < 2; j++) {
      const pr = pairs[i + j];
      if (!pr) continue;
      const x = w.margin + j * half;
      w.text(pr[0], { x, size: 9, color: PDF_COLORS.MUTED, width: 90, advance: false });
      w.text(pr[1], { x: x + 92, size: 9, bold: true, width: half - 100, advance: false });
    }
    w.y -= 14;
  }
  w.gap(4);
  w.rule();

  // Earnings | Deductions side by side
  const block = (top: number, x: number, title: string, rows: { label: string; amount: number }[], total?: { label: string; amount: number }) => {
    w.y = top;
    const width = half - 12;
    w.text(title.toUpperCase(), { x, size: 8, bold: true, color: PDF_COLORS.MUTED, width });
    for (const r of rows) {
      w.text(r.label, { x, size: 9, width: width - 90, advance: false });
      w.text(fmtMoney(r.amount), { x, size: 9, width, align: "right" });
    }
    if (total) {
      w.gap(2);
      w.page.drawLine({ start: { x, y: w.y }, end: { x: x + width, y: w.y }, thickness: 0.6, color: PDF_COLORS.RULE });
      w.gap(4);
      w.text(total.label, { x, size: 9, bold: true, width: width - 90, advance: false });
      w.text(fmtMoney(total.amount), { x, size: 9, bold: true, width, align: "right" });
    }
    return w.y;
  };
  const colTop = w.y;
  const y1 = block(colTop, w.margin, "Earnings", l.earnings, { label: "Gross pay", amount: l.gross });
  const y2 = block(colTop, w.margin + half + 12, "Deductions", l.deductions, { label: "Total deductions", amount: l.totalDeductions });
  w.y = Math.min(y1, y2) - 10;
  w.band("NET PAY", fmtMoney(l.net));

  // Employer contributions
  const y3 = block(w.y, w.margin, "Employer contributions", l.employer);
  w.y = y3 - 10;
  w.text(`Working days: ${Number(item.workingDays)}   Unpaid leave: ${Number(item.unpaidLeaveDays)} day(s)   Overtime: ${Number(item.overtimeHours)} h`, { size: 8, color: PDF_COLORS.MUTED });
  w.gap(6);
  w.text("This is a computer-generated payslip and requires no signature. Please report discrepancies to HR within 7 days.", { size: 8, color: PDF_COLORS.MUTED });
  w.footerOnAllPages(`${company.name} - Private & Confidential`);
  return w.bytes();
}
