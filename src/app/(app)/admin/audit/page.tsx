import type { Metadata } from "next";
import { ScrollText } from "lucide-react";
import { requirePagePermission } from "@/server/auth/current";
import { listAuditLogs } from "@/server/services/admin";
import { listAuditActors, listAuditEntityTypes } from "@/server/services/config";
import { EmptyState, FilterBar, FilterField, NativeInput, NativeSelect, PageHeader, Pager, Section, StatusBadge, type Tone } from "@/components/app/ui-kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDateTime, humanize } from "@/lib/format";
import { flat, sp, spDate, spEnum, spPage, spUuid } from "@/lib/search-params";

export const metadata: Metadata = { title: "Audit Log" };

const CATEGORIES = ["SECURITY", "DATA", "WORKFLOW", "SYSTEM"] as const;
const TONE: Record<(typeof CATEGORIES)[number], Tone> = { SECURITY: "danger", DATA: "info", WORKFLOW: "navy", SYSTEM: "neutral" };

export default async function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  const ctx = await requirePagePermission("audit.view");
  const params = await searchParams;
  const [actors, entityTypes] = await Promise.all([listAuditActors(), listAuditEntityTypes()]);
  const entityType = sp(params, "entityType", 60);
  const f = {
    category: spEnum(params, "category", CATEGORIES),
    q: sp(params, "q"),
    entityType: entityType && entityTypes.includes(entityType) ? entityType : undefined,
    actorId: spUuid(params, "actorId"),
    from: spDate(params, "from"),
    to: spDate(params, "to"),
    page: spPage(params),
    pageSize: 30,
  };
  const { rows, total } = await listAuditLogs(ctx, f);

  return (
    <>
      <PageHeader title="Audit Log" description="Append-only record of security events, data changes, approvals and configuration changes. Sensitive values are never stored in the log." />
      <Section contentClassName="px-0 py-0">
        <FilterBar action="/admin/audit" resetHref="/admin/audit">
          <FilterField label="Search">
            <NativeInput name="q" defaultValue={f.q} placeholder="Action or summary" />
          </FilterField>
          <FilterField label="Category">
            <NativeSelect name="category" defaultValue={f.category} options={CATEGORIES.map((c) => ({ value: c, label: humanize(c) }))} />
          </FilterField>
          <FilterField label="Record type">
            <NativeSelect name="entityType" defaultValue={f.entityType} options={entityTypes.map((t) => ({ value: t, label: t }))} />
          </FilterField>
          <FilterField label="User">
            <NativeSelect name="actorId" defaultValue={f.actorId} options={actors.map((a) => ({ value: a.id, label: a.name }))} />
          </FilterField>
          <FilterField label="From">
            <NativeInput type="date" name="from" defaultValue={f.from} />
          </FilterField>
          <FilterField label="To">
            <NativeInput type="date" name="to" defaultValue={f.to} />
          </FilterField>
        </FilterBar>
        {rows.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">When</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Summary</TableHead>
                <TableHead>By</TableHead>
                <TableHead className="pr-5">IP address</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="tabular pl-5 whitespace-nowrap">{fmtDateTime(r.createdAt)}</TableCell>
                  <TableCell>
                    <StatusBadge tone={TONE[r.category]} label={humanize(r.category)} />
                  </TableCell>
                  <TableCell>
                    <span className="block font-mono text-xs">{r.action}</span>
                    <span className="block text-xs text-muted-foreground">{r.entityType}</span>
                  </TableCell>
                  <TableCell className="max-w-md text-sm whitespace-normal">{r.summary}</TableCell>
                  <TableCell>{r.actor?.name ?? <span className="text-muted-foreground">System</span>}</TableCell>
                  <TableCell className="pr-5 font-mono text-xs text-muted-foreground">{r.ipAddress ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState icon={<ScrollText />} title="No audit entries match" description="Try a wider date range or clear the filters." />
        )}
        <Pager page={f.page} pageSize={f.pageSize} total={total} basePath="/admin/audit" query={flat(params)} />
      </Section>
    </>
  );
}
