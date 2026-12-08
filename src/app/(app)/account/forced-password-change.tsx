"use client";

import { useRouter } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { FormBuilder } from "@/components/app/form-builder";
import { Section } from "@/components/app/ui-kit";
import { changePasswordSchema } from "@/lib/validation/account";
import { changePasswordAction } from "./actions";

export const PASSWORD_FIELDS = [
  { name: "currentPassword", label: "Current password", type: "password" as const, span: 2 as const, required: true },
  { name: "newPassword", label: "New password", type: "password" as const, required: true, description: "At least 10 characters, with upper- and lower-case letters and a digit." },
  { name: "confirmPassword", label: "Confirm new password", type: "password" as const, required: true },
];

export function ForcedPasswordChange() {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-xl py-10">
      <Section title={<span className="flex items-center gap-2"><ShieldAlert className="size-5 text-amber-600" /> Set a new password to continue</span>} description="Your account was issued a temporary password. For your security, choose a new one before using PeopleHub.">
        <FormBuilder schema={changePasswordSchema} action={changePasswordAction} fields={PASSWORD_FIELDS} submitLabel="Change password" onSuccess={() => router.refresh()} />
      </Section>
    </div>
  );
}
