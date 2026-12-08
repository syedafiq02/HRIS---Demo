import type { Metadata } from "next";
import { assertUuidParam, loadOr404 } from "@/server/page";
import { requirePagePermission } from "@/server/auth/current";
import { getEmployeeProfile } from "@/server/services/employees";
import { orgOptions } from "@/server/services/organization";
import { PageHeader, Section } from "@/components/app/ui-kit";
import { fromDbDate } from "@/lib/time";
import { EditEmployeeForm } from "../../forms";

export const metadata: Metadata = { title: "Edit employee" };

export default async function EditEmployeePage({ params }: PageProps<"/employees/[id]/edit">) {
  const id = assertUuidParam((await params).id);
  const ctx = await requirePagePermission("employee.update");
  const [{ employee: e }, org] = await Promise.all([loadOr404(getEmployeeProfile(ctx, id)), orgOptions()]);
  const d = (v: Date | null) => (v ? fromDbDate(v) : "");
  const values = {
    firstName: e.firstName,
    lastName: e.lastName,
    preferredName: e.preferredName ?? "",
    gender: e.gender,
    dateOfBirth: d(e.dateOfBirth),
    maritalStatus: e.maritalStatus,
    nationality: e.nationality,
    citizenship: e.citizenship,
    workEmail: e.workEmail,
    personalEmail: e.personalEmail ?? "",
    phone: e.phone ?? "",
    addressLine1: e.addressLine1 ?? "",
    addressLine2: e.addressLine2 ?? "",
    city: e.city ?? "",
    state: e.state ?? "",
    postcode: e.postcode ?? "",
    departmentId: e.departmentId,
    positionId: e.positionId,
    managerId: e.managerId,
    workScheduleId: e.workScheduleId,
    employmentType: e.employmentType,
    joinDate: d(e.joinDate),
    probationEndDate: d(e.probationEndDate),
    contractEndDate: d(e.contractEndDate),
    epfNumber: e.epfNumber ?? "",
    socsoNumber: e.socsoNumber ?? "",
    taxResident: e.taxResident,
    spouseWorking: e.spouseWorking,
    childrenCount: e.childrenCount,
    childReliefAmount: e.childReliefAmount,
    disabledSelf: e.disabledSelf,
    disabledSpouse: e.disabledSpouse,
    zakatMonthly: e.zakatMonthly,
    epfEmployeeRateOverride: e.epfEmployeeRateOverride ?? "",
    eisExempt: e.eisExempt,
  };
  return (
    <>
      <PageHeader title={`Edit ${e.firstName} ${e.lastName}`} description={`${e.employeeNo} · Changes are audit-logged.`} back={{ href: `/employees/${id}`, label: "Profile" }} />
      <Section>
        <EditEmployeeForm id={id} org={org} values={values} masked={{ ic: e.icNumberLast4, passport: e.passportLast4, tax: e.taxNumberLast4 }} />
      </Section>
    </>
  );
}
