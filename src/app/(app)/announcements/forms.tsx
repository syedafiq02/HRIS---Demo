"use client";

import { FormDialog } from "@/components/app/form-dialog";
import { ConfirmAction } from "@/components/app/confirm-action";
import type { Option } from "@/components/app/form-builder";
import { z } from "zod";
import { deleteAnnouncementAction, saveAnnouncementAction } from "./actions";

const schema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(3, "Title is too short").max(150),
  body: z.string().trim().min(5, "Write the announcement").max(5000),
  departmentId: z.string().optional().nullable(),
  isPinned: z.boolean(),
  expiresAt: z.string().optional().nullable(),
});

export function AnnouncementDialog({ departments, item }: { departments: Option[]; item?: { id: string; title: string; body: string; departmentId: string | null; isPinned: boolean; expiresAt: string | null } }) {
  return (
    <FormDialog
      title={item ? "Edit announcement" : "New announcement"}
      description={item ? undefined : "Everyone in the audience is notified in PeopleHub."}
      triggerLabel={item ? "Edit" : "New announcement"}
      triggerVariant={item ? "ghost" : "default"}
      triggerSize={item ? "xs" : "default"}
      schema={schema}
      action={saveAnnouncementAction}
      hidden={item ? { id: item.id } : undefined}
      defaultValues={{ title: item?.title ?? "", body: item?.body ?? "", departmentId: item?.departmentId ?? null, isPinned: item?.isPinned ?? false, expiresAt: item?.expiresAt ?? "" }}
      fields={[
        { name: "title", label: "Title", required: true, span: 2 },
        { name: "departmentId", label: "Audience", type: "select", options: departments, allowEmpty: true, placeholder: "Whole company", description: "Leave empty for the whole company." },
        { name: "expiresAt", label: "Show until", type: "date" },
        { name: "isPinned", label: "Pin to the top", type: "checkbox", span: 2 },
        { name: "body", label: "Message", type: "textarea", required: true },
      ]}
      wide
    />
  );
}

export function DeleteAnnouncement({ id }: { id: string }) {
  return <ConfirmAction label="Remove" size="xs" variant="ghost" title="Remove this announcement?" action={() => deleteAnnouncementAction({ id })} confirmLabel="Remove" />;
}
