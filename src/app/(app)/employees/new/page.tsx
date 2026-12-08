import type { Metadata } from "next";
import { requirePagePermission, can } from "@/server/auth/current";
import { orgOptions } from "@/server/services/organization";
import { PageHeader, Section } from "@/components/app/ui-kit";
import { NewEmployeeForm } from "../forms";

export const metadata: Metadata = { title: "Add employee" };

export default async function NewEmployeePage() {
  const ctx = await requirePagePermission("employee.create");
  const org = await orgOptions();
  return (
    <>
      <PageHeader title="Add employee" description="Creates the employee record, an onboarding checklist and (optionally) a PeopleHub login." back={{ href: "/employees", label: "Employees" }} />
      <Section>
        <NewEmployeeForm org={org} canSetSalary={can(ctx, "salary.manage")} canGrantHr={can(ctx, "role.manage")} />
      </Section>
    </>
  );
}
