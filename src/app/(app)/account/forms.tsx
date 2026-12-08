"use client";

import { FormBuilder } from "@/components/app/form-builder";
import { FormDialog } from "@/components/app/form-dialog";
import { ConfirmAction } from "@/components/app/confirm-action";
import { changePasswordSchema } from "@/lib/validation/account";
import { selfProfileSchema } from "@/lib/validation/employee";
import { changePasswordAction, signOutOtherSessionsAction, updateSelfProfileAction } from "./actions";
import { PASSWORD_FIELDS } from "./forced-password-change";

export function ChangePasswordForm() {
  return <FormBuilder schema={changePasswordSchema} action={changePasswordAction} fields={PASSWORD_FIELDS} submitLabel="Change password" resetOnSuccess />;
}

export function SignOutOthersButton({ disabled }: { disabled: boolean }) {
  return <ConfirmAction label="Sign out other sessions" disabled={disabled} title="Sign out everywhere else?" description="All other browsers and devices signed in to your account are signed out immediately." action={() => signOutOtherSessionsAction()} confirmLabel="Sign out others" />;
}

export function SelfProfileDialog({ values }: { values: Record<string, unknown> }) {
  return (
    <FormDialog
      title="Update contact details"
      description="Changes to your name, IC, bank or tax details must be made by HR."
      triggerLabel="Update details"
      triggerVariant="outline"
      triggerSize="sm"
      schema={selfProfileSchema}
      action={updateSelfProfileAction}
      defaultValues={values}
      fields={[
        { name: "preferredName", label: "Preferred name" },
        { name: "phone", label: "Phone" },
        { name: "personalEmail", label: "Personal email", type: "email", span: 2 },
        { name: "addressLine1", label: "Address line 1", span: 2 },
        { name: "addressLine2", label: "Address line 2", span: 2 },
        { name: "city", label: "City" },
        { name: "postcode", label: "Postcode" },
        { name: "state", label: "State" },
      ]}
    />
  );
}
