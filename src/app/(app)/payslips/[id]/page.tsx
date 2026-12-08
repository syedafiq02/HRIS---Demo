import type { Metadata } from "next";
import { FileDown } from "lucide-react";
import { requireAuth } from "@/server/auth/current";
import { assertUuidParam, loadOr404 } from "@/server/page";
import { getPayslipDetail } from "@/server/services/payroll";
import { getCompany } from "@/server/services/settings";
import { PageHeader } from "@/components/app/ui-kit";
import { PayslipDocument } from "@/components/app/payslip";
import { PrintButton } from "@/components/app/print-button";
import { Button } from "@/components/ui/button";
import { fmtMonth } from "@/lib/format";

export const metadata: Metadata = { title: "Payslip" };

export default async function PayslipPage({ params }: PageProps<"/payslips/[id]">) {
  const id = assertUuidParam((await params).id);
  const ctx = await requireAuth();
  const item = await loadOr404(getPayslipDetail(ctx, id));
  const company = await getCompany();
  const own = item.employeeId === ctx.employeeId;
  return (
    <>
      <div className="no-print">
        <PageHeader
          title={`Payslip — ${fmtMonth(item.run.period.year, item.run.period.month)}`}
          back={own ? { href: "/payslips", label: "My Payslips" } : { href: `/payroll/runs/${item.runId}`, label: "Payroll run" }}
          actions={
            <div className="flex gap-2">
              <PrintButton />
              <Button asChild>
                <a href={`/api/payslips/${id}/pdf`}>
                  <FileDown /> Download PDF
                </a>
              </Button>
            </div>
          }
        />
      </div>
      <PayslipDocument item={item} company={company} />
    </>
  );
}
