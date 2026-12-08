import { fmtDate, fmtMoney, fmtMonth } from "@/lib/format";
import { fromDbDate } from "@/lib/time";
import type { getPayslipDetail } from "@/server/services/payroll";
import type { getCompany } from "@/server/services/settings";

type Item = Awaited<ReturnType<typeof getPayslipDetail>>;
type Company = Awaited<ReturnType<typeof getCompany>>;
export type PayslipSnap = { employeeNo: string; name: string; department: string | null; position: string | null; icLast4: string | null; epfNumber: string | null; socsoNumber: string | null; taxNumberLast4: string | null; bank: string | null };

/** Payslip lines, shared by the HTML view and the PDF renderer. */
export function payslipLines(item: Item) {
  const n = (v: { toString(): string }) => Number(v);
  const earnings = item.earnings.map((e) => ({ label: e.name, amount: n(e.amount) }));
  const empDed = item.deductions.filter((d) => d.kind !== "EMPLOYER_STATUTORY").map((d) => ({ label: d.name, amount: n(d.amount) }));
  const employer = item.deductions.filter((d) => d.kind === "EMPLOYER_STATUTORY").map((d) => ({ label: d.name, amount: n(d.amount) }));
  return { earnings, deductions: empDed, employer, gross: n(item.grossEarnings), totalDeductions: n(item.totalDeductions), net: n(item.netPay) };
}

function Lines({ title, rows, total, totalLabel }: { title: string; rows: { label: string; amount: number }[]; total?: number; totalLabel?: string }) {
  return (
    <div>
      <p className="border-b border-slate-300 pb-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">{title}</p>
      <table className="w-full text-sm">
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="py-1">{r.label}</td>
              <td className="py-1 text-right tabular-nums">{fmtMoney(r.amount)}</td>
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td className="py-1 text-slate-400">—</td>
            </tr>
          )}
        </tbody>
        {total !== undefined && (
          <tfoot>
            <tr className="border-t border-slate-300 font-semibold">
              <td className="py-1.5">{totalLabel}</td>
              <td className="py-1.5 text-right tabular-nums">{fmtMoney(total)}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

export function PayslipDocument({ item, company }: { item: Item; company: Company }) {
  const s = item.snapshot as PayslipSnap;
  const p = item.run.period;
  const l = payslipLines(item);
  const reversal = item.run.type === "REVERSAL";
  return (
    <article className="mx-auto max-w-3xl rounded-xl border bg-white p-8 text-[#172b43] shadow-sm print:border-0 print:p-0 print:shadow-none">
      <header className="flex items-start justify-between gap-6 border-b-2 border-[#142b45] pb-4">
        <div>
          <p className="text-lg font-bold">{company.legalName ?? company.name}</p>
          {company.registrationNo && <p className="text-xs text-slate-500">Company No. {company.registrationNo}</p>}
          <p className="text-xs text-slate-500">{[company.addressLine1, company.addressLine2, [company.postcode, company.city].filter(Boolean).join(" "), company.state].filter(Boolean).join(", ")}</p>
        </div>
        <div className="text-right">
          <p className="text-xl font-semibold tracking-tight">{reversal ? "PAYSLIP REVERSAL" : "PAYSLIP"}</p>
          <p className="text-sm">{fmtMonth(p.year, p.month)}</p>
          {item.payslip && <p className="font-mono text-xs text-slate-500">{item.payslip.payslipNo}</p>}
        </div>
      </header>
      <section className="grid grid-cols-2 gap-x-8 gap-y-1 border-b py-4 text-sm">
        {[
          ["Name", s.name],
          ["Employee no.", s.employeeNo],
          ["Department", s.department ?? "—"],
          ["Position", s.position ?? "—"],
          ["MyKad / passport", s.icLast4 ? `••••${s.icLast4}` : "—"],
          ["Pay date", fmtDate(fromDbDate(p.payDate))],
          ["EPF no.", s.epfNumber ?? "—"],
          ["SOCSO no.", s.socsoNumber ?? "—"],
          ["Tax no.", s.taxNumberLast4 ? `••••${s.taxNumberLast4}` : "—"],
          ["Bank", s.bank ?? "—"],
        ].map(([k, v]) => (
          <div key={k} className="flex gap-2">
            <span className="w-32 shrink-0 text-slate-500">{k}</span>
            <span className="font-medium">{v}</span>
          </div>
        ))}
      </section>
      <section className="grid gap-6 py-4 sm:grid-cols-2">
        <Lines title="Earnings" rows={l.earnings} total={l.gross} totalLabel="Gross pay" />
        <Lines title="Deductions" rows={l.deductions} total={l.totalDeductions} totalLabel="Total deductions" />
      </section>
      <section className="flex items-center justify-between rounded-lg bg-[#142b45] px-5 py-3 text-white">
        <span className="text-sm font-medium">Net pay</span>
        <span className="text-2xl font-semibold tabular-nums">{fmtMoney(l.net)}</span>
      </section>
      <section className="grid gap-6 pt-4 sm:grid-cols-2">
        <Lines title="Employer contributions" rows={l.employer} />
        <div className="text-xs text-slate-500 sm:pt-6">
          <p>Working days: {Number(item.workingDays)} · Unpaid leave: {Number(item.unpaidLeaveDays)} day(s) · Overtime: {Number(item.overtimeHours)} h</p>
          <p className="mt-2">This is a computer-generated payslip and requires no signature. Please report discrepancies to HR within 7 days.</p>
        </div>
      </section>
    </article>
  );
}
