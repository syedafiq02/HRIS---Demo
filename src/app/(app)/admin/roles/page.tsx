import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { requirePagePermission } from "@/server/auth/current";
import { PERMISSIONS } from "@/server/auth/permissions";
import { listRoles } from "@/server/services/admin";
import { EmptyState, PageHeader, Section, StatusBadge } from "@/components/app/ui-kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DeleteRoleButton, RoleDialog, type PermissionDef, type RoleData } from "./forms";

export const metadata: Metadata = { title: "Roles & Permissions" };

export default async function RolesPage() {
  const ctx = await requirePagePermission("role.manage");
  const roles = await listRoles(ctx);
  const catalogue: PermissionDef[] = Object.entries(PERMISSIONS).map(([key, v]) => ({ key, module: v.module, description: v.description }));
  const modules = [...new Set(catalogue.map((p) => p.module))];

  return (
    <>
      <PageHeader title="Roles & Permissions" description="Roles are named bundles of permissions. Every server action and page checks permissions on the server." actions={<RoleDialog catalogue={catalogue} />} />
      <Section contentClassName="px-0 py-0">
        {roles.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Role</TableHead>
                <TableHead>Coverage by module</TableHead>
                <TableHead className="text-right">Users</TableHead>
                <TableHead className="pr-5 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {roles.map((r) => {
                const keys = r.permissions.map((p) => p.permission.key);
                const data: RoleData = { id: r.id, key: r.key, name: r.name, description: r.description, isSystem: r.isSystem, permissions: keys };
                return (
                  <TableRow key={r.id}>
                    <TableCell className="max-w-72 pl-5 whitespace-normal">
                      <span className="flex items-center gap-2 font-medium">
                        {r.name} {r.isSystem && <StatusBadge tone="navy" label="System" />}
                      </span>
                      <span className="block font-mono text-xs text-muted-foreground">{r.key}</span>
                      {r.description && <span className="mt-1 block text-xs text-muted-foreground">{r.description}</span>}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <div className="flex flex-wrap gap-1">
                        {modules.map((m) => {
                          const total = catalogue.filter((p) => p.module === m).length;
                          const have = catalogue.filter((p) => p.module === m && keys.includes(p.key)).length;
                          if (!have) return null;
                          return <StatusBadge key={m} tone={have === total ? "info" : "neutral"} label={`${m} ${have}/${total}`} />;
                        })}
                        {!keys.length && <span className="text-xs text-muted-foreground">No permissions</span>}
                      </div>
                    </TableCell>
                    <TableCell className="tabular text-right">
                      <Link className="text-[#2563eb] hover:underline" href={`/admin/users?roleId=${r.id}`}>
                        {r._count.users}
                      </Link>
                    </TableCell>
                    <TableCell className="pr-5">
                      <div className="flex justify-end gap-1">
                        <RoleDialog catalogue={catalogue} role={data} />
                        <RoleDialog catalogue={catalogue} copyFrom={{ ...data, key: "" }} />
                        {!r.isSystem && <DeleteRoleButton id={r.id} name={r.name} />}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <EmptyState icon={<ShieldCheck />} title="No roles" />
        )}
      </Section>
    </>
  );
}
