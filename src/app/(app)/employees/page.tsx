import type { Metadata } from "next";
import Link from "next/link";
import { Users } from "lucide-react";
import { requirePagePermission, can } from "@/server/auth/current";
import { listEmployees } from "@/server/services/employees";
import { orgOptions } from "@/server/services/organization";
import { EmptyState, FilterBar, FilterField, NativeInput, NativeSelect, PageHeader, Pager, Section, StatusBadge } from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EMPLOYMENT_STATUSES, EMPLOYMENT_TYPES } from "@/lib/validation/employee";
import { fmtDate, humanize, initials } from "@/lib/format";
import { flat, sp, spEnum, spPage, spUuid } from "@/lib/search-params";
import { fromDbDate } from "@/lib/time";

export const metadata: Metadata = { title: "Employees" };

export default async function EmployeesPage({ searchParams }: PageProps<"/employees">) {
  const ctx = await requirePagePermission("employee.view.all", "employee.view.team");
  const params = await searchParams;
  const f = {
    q: sp(params, "q"),
    departmentId: spUuid(params, "departmentId"),
    status: spEnum(params, "status", EMPLOYMENT_STATUSES),
    employmentType: spEnum(params, "employmentType", EMPLOYMENT_TYPES),
    page: spPage(params),
    pageSize: 20,
  };
  const [{ rows, total }, org] = await Promise.all([listEmployees(ctx, f), orgOptions()]);
  const all = can(ctx, "employee.view.all");

  return (
    <>
      <PageHeader
        title={all ? "Employees" : "My Team"}
        description={all ? "Company directory and employee records." : "Your direct reports and everyone in the departments you head."}
        actions={
          can(ctx, "employee.create") ? (
            <Button asChild>
              <Link href="/employees/new">Add employee</Link>
            </Button>
          ) : undefined
        }
      />
      <Section contentClassName="px-0 py-0">
        <FilterBar action="/employees" resetHref="/employees">
          <FilterField label="Search">
            <NativeInput name="q" defaultValue={f.q} placeholder="Name, email or employee no." />
          </FilterField>
          {all && (
            <FilterField label="Department">
              <NativeSelect name="departmentId" defaultValue={f.departmentId} options={org.departments} />
            </FilterField>
          )}
          <FilterField label="Status">
            <NativeSelect name="status" defaultValue={f.status} options={EMPLOYMENT_STATUSES.map((s) => ({ value: s, label: humanize(s) }))} />
          </FilterField>
          <FilterField label="Type">
            <NativeSelect name="employmentType" defaultValue={f.employmentType} options={EMPLOYMENT_TYPES.map((s) => ({ value: s, label: humanize(s) }))} />
          </FilterField>
        </FilterBar>
        {rows.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Employee</TableHead>
                <TableHead>Department / position</TableHead>
                <TableHead>Manager</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead className="pr-5">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="pl-5">
                    <Link href={`/employees/${e.id}`} className="flex items-center gap-3 hover:underline">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#25496d] text-xs font-semibold text-white">{initials(`${e.firstName} ${e.lastName}`)}</span>
                      <span className="min-w-0">
                        <span className="block font-medium text-foreground">
                          {e.firstName} {e.lastName}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {e.employeeNo} · {e.workEmail}
                        </span>
                      </span>
                    </Link>
                  </TableCell>
                  <TableCell>
                    <span className="block">{e.department?.name ?? "—"}</span>
                    <span className="block text-xs text-muted-foreground">{e.position?.title ?? ""}</span>
                  </TableCell>
                  <TableCell>{e.manager ? `${e.manager.firstName} ${e.manager.lastName}` : "—"}</TableCell>
                  <TableCell>{humanize(e.employmentType)}</TableCell>
                  <TableCell className="tabular">{fmtDate(fromDbDate(e.joinDate))}</TableCell>
                  <TableCell className="pr-5">
                    <StatusBadge status={e.status} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState icon={<Users />} title="No employees found" description="Try a different search or clear the filters." />
        )}
        <Pager page={f.page} pageSize={f.pageSize} total={total} basePath="/employees" query={flat(params)} />
      </Section>
    </>
  );
}
