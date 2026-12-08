"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentAuth } from "@/server/auth/current";
import { markAllNotificationsRead, markNotificationRead } from "@/server/services/admin";

export async function markReadAction(id: string) {
  const ctx = await getCurrentAuth();
  if (!ctx || !z.string().uuid().safeParse(id).success) return;
  await markNotificationRead(ctx.userId, id); // scoped to the caller's own notifications
  revalidatePath("/", "layout");
}

export async function markAllReadAction() {
  const ctx = await getCurrentAuth();
  if (!ctx) return;
  await markAllNotificationsRead(ctx.userId);
  revalidatePath("/", "layout");
}
