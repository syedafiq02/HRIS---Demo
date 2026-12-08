import type { Metadata } from "next";
import Link from "next/link";
import { Monitor } from "lucide-react";
import { db } from "@/lib/db";
import { requireAuth, can } from "@/server/auth/current";
import { getEmployeeProfile } from "@/server/services/employees";
import { DescriptionList, PageHeader, Section, StatusBadge } from "@/components/app/ui-kit";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fmtDate, fmtDateTime, humanize, relativeTime } from "@/lib/format";
import { spEnum } from "@/lib/search-params";
import { fromDbDate } from "@/lib/time";
import { DeleteContactButton, EmergencyContactDialog, RevealValue, SeparationDialog } from "../employees/forms";
import { ChangePasswordForm, SelfProfileDialog, SignOutOthersButton } from "./forms";

export const metadata: Metadata = { title: "My Account" };

function browserOf(ua: string | null) {
  if (!ua) return "Unknown device";
  const b = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return `${b}${os ? ` on ${os}` : ""}`;
}

export default async function AccountPage({ searchParams }: PageProps<"/account">) {
  const ctx = await requireAuth();
  const tab = spEnum(await searchParams, "tab", ["profile", "security"] as const) ?? (ctx.employeeId ? "profile" : "security");
  const user = await db.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { email: true, lastLoginAt: true, passwordChangedAt: true, roles: { select: { role: { select: { name: true } } } } } });

  return (
    <>
      <PageHeader title="My Account" description={user.email} />
      <Tabs value={tab} className="mb-4">
        <TabsList>
          {ctx.employeeId && <TabsTrigger value="profile" asChild><Link href="/account?tab=profile">Profile</Link></TabsTrigger>}
          <TabsTrigger value="security" asChild><Link href="/account?tab=security">Password & sessions</Link></TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === "profile" && ctx.employeeId ? <Profile employeeId={ctx.employeeId} ctx={ctx} /> : <Security ctx={ctx} user={user} />}
    </>
  );
}

async function Profile({ employeeId, ctx }: { employeeId: string; ctx: Awaited<ReturnType<typeof requireAuth>> }) {
  const { employee: e } = await getEmployeeProfile(ctx, employeeId);
  const bank = e.bankAccounts.find((b) => b.isPrimary) ?? e.bankAccounts[0];
  const openSep = e.separations.find((s) => s.status === "PENDING" || s.status === "APPROVED");
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Section
          title="Personal & contact"
          actions={can(ctx, "profile.update_self") ? <SelfProfileDialog values={{ preferredName: e.preferredName ?? "", phone: e.phone ?? "", personalEmail: e.personalEmail ?? "", addressLine1: e.addressLine1 ?? "", addressLine2: e.addressLine2 ?? "", city: e.city ?? "", state: e.state ?? "", postcode: e.postcode ?? "" }} /> : undefined}
        >
          <DescriptionList
            items={[
              { label: "Name", value: `${e.firstName} ${e.lastName}${e.preferredName ? ` ("${e.preferredName}")` : ""}` },
              { label: "Employee no.", value: e.employeeNo },
              { label: "Date of birth", value: fmtDate(fromDbDate(e.dateOfBirth)) },
              { label: "MyKad / MyPR", value: <RevealValue employeeId={e.id} field="icNumber" masked={e.icNumberLast4} /> },
              { label: "Work email", value: e.workEmail },
              { label: "Personal email", value: e.personalEmail ?? "—" },
              { label: "Phone", value: e.phone ?? "—" },
              { label: "Address", value: [e.addressLine1, e.addressLine2, [e.postcode, e.city].filter(Boolean).join(" "), e.state].filter(Boolean).join(", ") || "—" },
            ]}
          />
        </Section>
        <Section title="Emergency contacts" actions={<EmergencyContactDialog employeeId={e.id} />}>
          {e.emergencyContacts.length ? (
            <ul className="divide-y">
              {e.emergencyContacts.map((c) => (
                <li key={c.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                  <div>
                    <p className="font-medium">{c.name} <span className="font-normal text-muted-foreground">· {c.relationship}</span></p>
                    <p className="text-muted-foreground">{c.phone}{c.altPhone ? ` / ${c.altPhone}` : ""}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <EmergencyContactDialog employeeId={e.id} contact={c} />
                    <DeleteContactButton id={c.id} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Add at least one person we can contact in an emergency.</p>
          )}
        </Section>
      </div>
      <div className="space-y-4">
        <Section title="Employment">
          <DescriptionList
            columns={1}
            items={[
              { label: "Position", value: e.position?.title ?? "—" },
              { label: "Department", value: e.department?.name ?? "—" },
              { label: "Manager", value: e.manager ? `${e.manager.firstName} ${e.manager.lastName}` : "—" },
              { label: "Joined", value: fmtDate(fromDbDate(e.joinDate)) },
              { label: "Status", value: <StatusBadge status={e.status} /> },
            ]}
          />
        </Section>
        <Section title="Statutory & bank" description="Contact HR to change these details.">
          <DescriptionList
            columns={1}
            items={[
              { label: "EPF no.", value: e.epfNumber ?? "—" },
              { label: "SOCSO no.", value: e.socsoNumber ?? "—" },
              { label: "Income tax no.", value: <RevealValue employeeId={e.id} field="taxNumber" masked={e.taxNumberLast4} /> },
              { label: "Salary account", value: bank ? <span>{bank.bankName} <RevealValue employeeId={e.id} field="bankAccount" bankAccountId={bank.id} masked={bank.accountLast4} /></span> : "—" },
            ]}
          />
        </Section>
        <Section title="Resignation">
          {openSep ? (
            <p className="text-sm">
              {humanize(openSep.type)} — last working day <strong>{fmtDate(fromDbDate(openSep.lastWorkingDate))}</strong> <StatusBadge status={openSep.status} />
            </p>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">Submit your resignation for HR to review.</p>
              <SeparationDialog employeeId={e.id} self />
            </div>
          )}
        </Section>
      </div>
    </div>
  );
}

async function Security({ ctx, user }: { ctx: Awaited<ReturnType<typeof requireAuth>>; user: { lastLoginAt: Date | null; passwordChangedAt: Date | null; roles: { role: { name: string } }[] } }) {
  const sessions = await db.session.findMany({ where: { userId: ctx.userId, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { lastSeenAt: "desc" } });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Section title="Change password" description="Changing your password signs out your other sessions.">
        <ChangePasswordForm />
      </Section>
      <div className="space-y-4">
        <Section title="Account">
          <DescriptionList
            columns={1}
            items={[
              { label: "Roles", value: user.roles.map((r) => humanize(r.role.name)).join(", ") },
              { label: "Last sign-in", value: user.lastLoginAt ? fmtDateTime(user.lastLoginAt) : "—" },
              { label: "Password changed", value: user.passwordChangedAt ? fmtDateTime(user.passwordChangedAt) : "—" },
            ]}
          />
        </Section>
        <Section title="Active sessions" actions={<SignOutOthersButton disabled={sessions.length <= 1} />}>
          <ul className="divide-y">
            {sessions.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-2.5 text-sm">
                <Monitor className="size-4 text-muted-foreground" aria-hidden />
                <div className="flex-1">
                  <p className="font-medium">
                    {browserOf(s.userAgent)} {s.id === ctx.sessionId && <StatusBadge tone="success" label="This device" className="ml-1" />}
                  </p>
                  <p className="text-xs text-muted-foreground">Active {relativeTime(s.lastSeenAt)} · signed in {fmtDateTime(s.createdAt)}</p>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  );
}
