import type { Metadata } from "next";
import Link from "next/link";
import { UserCog } from "lucide-react";
import { requirePagePermission } from "@/server/auth/current";
import { listRoles, listUsers } from "@/server/services/admin";
import { orgOptions } from "@/server/services/organization";
import { EmptyState, FilterBar, FilterField, NativeInput, NativeSelect, PageHeader, Pager, Section, StatusBadge } from "@/components/app/ui-kit";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDateTime } from "@/lib/format";
import { flat, sp, spEnum, spPage, spUuid } from "@/lib/search-params";
import { ResetPasswordButton, RevokeSessionsButton, UnlockButton, UserDialog } from "./forms";

export const metadata: Metadata = { title: "Users" };

const STATUSES = ["active", "inactive", "locked"] as const;

export default async function UsersPage({ searchParams }: PageProps<"/admin/users">) {
  const ctx = await requirePagePermission("user.manage");
  const params = await searchParams;
  const f = { q: sp(params, "q"), roleId: spUuid(params, "roleId"), status: spEnum(params, "status", STATUSES), page: spPage(params), pageSize: 20 };
  const [{ rows, total }, roles, org] = await Promise.all([listUsers(ctx, f), listRoles(ctx), orgOptions()]);
  const roleOptions = roles.map((r) => ({ value: r.id, label: r.name }));
  const now = new Date();

  return (
    <>
      <PageHeader title="Users" description="Sign-in accounts, role assignments and account security." actions={<UserDialog roles={roleOptions} employees={org.employees} />} />
      <Section contentClassName="px-0 py-0">
        <FilterBar action="/admin/users" resetHref="/admin/users">
          <FilterField label="Search">
            <NativeInput name="q" defaultValue={f.q} placeholder="Name or email" />
          </FilterField>
          <FilterField label="Role">
            <NativeSelect name="roleId" defaultValue={f.roleId} options={roleOptions} />
          </FilterField>
          <FilterField label="Status">
            <NativeSelect name="status" defaultValue={f.status} options={STATUSES.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))} />
          </FilterField>
        </FilterBar>
        {rows.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">User</TableHead>
                <TableHead>Roles</TableHead>
                <TableHead>Employee</TableHead>
                <TableHead>Last sign-in</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="pr-5 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((u) => {
                const locked = !!u.lockedUntil && u.lockedUntil > now;
                const self = u.id === ctx.userId;
                return (
                  <TableRow key={u.id}>
                    <TableCell className="pl-5">
                      <span className="block font-medium">
                        {u.name} {self && <span className="text-xs font-normal text-muted-foreground">(you)</span>}
                      </span>
                      <span className="block text-xs text-muted-foreground">{u.email}</span>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {u.roles.map((r) => (
                          <Badge key={r.role.id} variant="secondary">
                            {r.role.name}
                          </Badge>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell>
                      {u.employee ? (
                        <Link className="text-[#2563eb] hover:underline" href={`/employees/${u.employee.id}`}>
                          {u.employee.employeeNo}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">Not linked</span>
                      )}
                    </TableCell>
                    <TableCell className="tabular">{u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : "Never"}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        <StatusBadge status={u.isActive ? "ACTIVE" : "INACTIVE"} />
                        {locked && <StatusBadge tone="danger" label="Locked" />}
                        {u.mustChangePassword && <StatusBadge tone="warning" label="Must change password" />}
                        {u.isDemo && <StatusBadge tone="neutral" label="Demo" />}
                      </div>
                    </TableCell>
                    <TableCell className="pr-5">
                      <div className="flex flex-wrap justify-end gap-1">
                        <UserDialog roles={roleOptions} employees={org.employees} user={{ id: u.id, name: u.name, email: u.email, employeeId: u.employee?.id ?? null, roleIds: u.roles.map((r) => r.role.id), isActive: u.isActive }} />
                        {locked && <UnlockButton id={u.id} />}
                        {!self && <ResetPasswordButton id={u.id} name={u.name} />}
                        {!self && <RevokeSessionsButton id={u.id} name={u.name} />}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <EmptyState icon={<UserCog />} title="No users found" description="Try a different search or clear the filters." />
        )}
        <Pager page={f.page} pageSize={f.pageSize} total={total} basePath="/admin/users" query={flat(params)} />
      </Section>
    </>
  );
}
