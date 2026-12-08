"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { z } from "zod";
import { FormDialog } from "@/components/app/form-dialog";
import { ConfirmAction } from "@/components/app/confirm-action";
import { OneTimeSecretDialog } from "@/components/app/one-time-secret";
import type { Option } from "@/components/app/form-builder";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { resetPasswordAction, revokeSessionsAction, saveUserAction, unlockUserAction } from "../actions";

const schema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(2, "Enter the full name").max(100),
  email: z.string().trim().email("Enter a valid email").max(120),
  employeeId: z.string().optional().nullable(),
  roleIds: z.array(z.string()).min(1, "Assign at least one role"),
  isActive: z.boolean(),
});

export type UserRow = { id: string; name: string; email: string; employeeId: string | null; roleIds: string[]; isActive: boolean };

export function UserDialog({ roles, employees, user }: { roles: Option[]; employees: Option[]; user?: UserRow }) {
  const [secret, setSecret] = useState<string | null>(null);
  const router = useRouter();
  return (
    <>
      <FormDialog
        title={user ? `Edit ${user.name}` : "New user"}
        description={user ? "Changes to roles take effect on the user's next request." : "A one-time password is generated. The user must change it at first sign-in."}
        triggerLabel={user ? "Edit" : "New user"}
        triggerVariant={user ? "ghost" : "default"}
        triggerSize={user ? "xs" : "default"}
        schema={schema}
        action={async (v) => {
          const res = await saveUserAction(v);
          if (res.ok && res.data.tempPassword) setSecret(res.data.tempPassword);
          return res;
        }}
        hidden={user ? { id: user.id } : undefined}
        defaultValues={{ name: user?.name ?? "", email: user?.email ?? "", employeeId: user?.employeeId ?? null, roleIds: user?.roleIds ?? [], isActive: user?.isActive ?? true }}
        fields={[
          { name: "name", label: "Full name", required: true },
          { name: "email", label: "Sign-in email", type: "email", required: true },
          { name: "employeeId", label: "Linked employee", type: "select", options: employees, allowEmpty: true, span: 2, description: "Links self-service (leave, payslips) to this login." },
          { name: "roleIds", label: "Roles", type: "multiselect", options: roles, span: 2, required: true },
          { name: "isActive", label: "Account active", type: "checkbox", span: 2, description: "Deactivating signs the user out everywhere." },
        ]}
      />
      <OneTimeSecretDialog
        title="User created"
        description="Share this one-time password through a secure channel. It is shown only once and must be changed at first sign-in."
        secret={secret}
        onClose={() => {
          setSecret(null);
          router.refresh();
        }}
      />
    </>
  );
}

export function ResetPasswordButton({ id, name }: { id: string; name: string }) {
  const [secret, setSecret] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="ghost" size="xs">
            Reset password
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset password for {name}?</AlertDialogTitle>
            <AlertDialogDescription>A temporary password is generated, the account is unlocked and all of the user&apos;s sessions are signed out.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await resetPasswordAction({ id });
                  if (res.ok) setSecret(res.data);
                  else toast.error(res.error);
                })
              }
            >
              Reset password
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <OneTimeSecretDialog title="Temporary password" description={`Give this to ${name} through a secure channel. It is shown only once and must be changed at next sign-in.`} secret={secret} onClose={() => setSecret(null)} />
    </>
  );
}

export function UnlockButton({ id }: { id: string }) {
  return <ConfirmAction label="Unlock" title="Unlock account" size="xs" variant="ghost" immediate action={() => unlockUserAction({ id })} />;
}

export function RevokeSessionsButton({ id, name }: { id: string; name: string }) {
  return <ConfirmAction label="Sign out everywhere" size="xs" variant="ghost" title={`Sign ${name} out of all devices?`} description="Every active session for this user ends immediately." confirmLabel="Sign out" action={() => revokeSessionsAction({ id })} />;
}
