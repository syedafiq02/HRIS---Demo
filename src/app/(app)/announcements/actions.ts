"use server";

import { z } from "zod";
import { runAction } from "@/server/action";
import { uuid } from "@/lib/validation/common";
import { announcementSchema, deleteAnnouncement, saveAnnouncement } from "@/server/services/admin";

export async function saveAnnouncementAction(raw: z.input<typeof announcementSchema>) {
  return runAction(announcementSchema, raw, (i, ctx) => saveAnnouncement(ctx, i).then((a) => a.id), { permission: "announcement.manage", message: "Announcement published" });
}
export async function deleteAnnouncementAction(raw: { id: string }) {
  return runAction(z.object({ id: uuid }), raw, (i, ctx) => deleteAnnouncement(ctx, i.id), { permission: "announcement.manage", message: "Announcement removed" });
}
