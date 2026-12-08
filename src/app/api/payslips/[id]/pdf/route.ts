import { getCurrentAuth } from "@/server/auth/current";
import { getPayslipDetail } from "@/server/services/payroll";
import { getCompany } from "@/server/services/settings";
import { renderPayslipPdf } from "@/server/pdf/payslip";
import { ForbiddenError, NotFoundError } from "@/lib/errors";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Payslip PDF. Authorisation is identical to the HTML view (owner or payroll viewer, audited). */
export async function GET(_req: Request, { params }: RouteContext<"/api/payslips/[id]/pdf">) {
  const { id } = await params;
  const ctx = await getCurrentAuth();
  if (!ctx) return new Response("Unauthorised", { status: 401 });
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });
  try {
    const item = await getPayslipDetail(ctx, id);
    const bytes = await renderPayslipPdf(item, await getCompany());
    const name = `payslip-${item.run.period.year}-${String(item.run.period.month).padStart(2, "0")}.pdf`;
    return new Response(new Uint8Array(bytes), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch (err) {
    if (err instanceof ForbiddenError) return new Response("Forbidden", { status: 403 });
    if (err instanceof NotFoundError) return new Response("Not found", { status: 404 });
    console.error("[payslip-pdf] failed", (err as Error)?.message);
    return new Response("Unable to generate payslip", { status: 500 });
  }
}
