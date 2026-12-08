import type { Metadata } from "next";
import Link from "next/link";
import { Building2, Briefcase } from "lucide-react";
import { requirePagePermission } from "@/server/auth/current";
import { listDepartments, listPositions, orgOptions } from "@/server/services/organization";
import { EmptyState, PageHeader, Section, StatusBadge } from "@/components/app/ui-kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { spEnum } from "@/lib/search-params";
import { DepartmentDialog, PositionDialog } from "./forms";

export const metadata: Metadata = { title: "Organisation" };

const TABS = ["departments", "positions"] as const;

export default async function OrganizationPage({ searchParams }: PageProps<"/admin/organization">) {
  await requirePagePermission("org.manage");
  const params = await searchParams;
  const tab = spEnum(params, "tab", TABS) ?? "departments";
  const [departments, positions, org] = await Promise.all([listDepartments(), listPositions(), orgOptions()]);
  const allDepts = departments.map((d) => ({ value: d.id, label: d.name }));

  return (
    <>
      <PageHeader
        title="Organisation"
        description="Departments, reporting structure and positions."
        actions={tab === "departments" ? <DepartmentDialog departments={allDepts} employees={org.employees} /> : <PositionDialog departments={allDepts} />}
      />
      <Tabs value={tab} className="mb-4">
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t} value={t} asChild>
              <Link href={`/admin/organization?tab=${t}`}>{t === "departments" ? `Departments (${departments.length})` : `Positions (${positions.length})`}</Link>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {tab === "departments" && (
        <Section contentClassName="px-0 py-0">
          {departments.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Department</TableHead>
                  <TableHead>Parent</TableHead>
                  <TableHead>Head</TableHead>
                  <TableHead className="text-right">Active staff</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="pr-5 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {departments.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="pl-5">
                      <span className="block font-medium">{d.name}</span>
                      <span className="block font-mono text-xs text-muted-foreground">{d.code}</span>
                    </TableCell>
                    <TableCell>{d.parent?.name ?? "—"}</TableCell>
                    <TableCell>{d.head ? `${d.head.firstName} ${d.head.lastName}` : <span className="text-muted-foreground">Not set</span>}</TableCell>
                    <TableCell className="tabular text-right">
                      <Link className="text-[#2563eb] hover:underline" href={`/employees?departmentId=${d.id}`}>
                        {d._count.employees}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={d.isActive ? "ACTIVE" : "INACTIVE"} />
                    </TableCell>
                    <TableCell className="pr-5 text-right">
                      <DepartmentDialog departments={allDepts} employees={org.employees} item={{ id: d.id, code: d.code, name: d.name, description: d.description, parentId: d.parentId, headId: d.headId, isActive: d.isActive }} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <EmptyState icon={<Building2 />} title="No departments yet" />
          )}
        </Section>
      )}

      {tab === "positions" && (
        <Section contentClassName="px-0 py-0">
          {positions.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Position</TableHead>
                  <TableHead>Grade</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead className="text-right">Employees</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="pr-5 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {positions.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="pl-5">
                      <span className="block font-medium">{p.title}</span>
                      <span className="block font-mono text-xs text-muted-foreground">{p.code}</span>
                    </TableCell>
                    <TableCell>{p.grade ?? "—"}</TableCell>
                    <TableCell>{p.department?.name ?? "Any"}</TableCell>
                    <TableCell className="tabular text-right">{p._count.employees}</TableCell>
                    <TableCell>
                      <StatusBadge status={p.isActive ? "ACTIVE" : "INACTIVE"} />
                    </TableCell>
                    <TableCell className="pr-5 text-right">
                      <PositionDialog departments={allDepts} item={{ id: p.id, code: p.code, title: p.title, grade: p.grade, description: p.description, departmentId: p.departmentId, isActive: p.isActive }} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <EmptyState icon={<Briefcase />} title="No positions yet" />
          )}
        </Section>
      )}
    </>
  );
}
