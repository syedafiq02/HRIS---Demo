"use server";

import { z } from "zod";
import { runAction } from "@/server/action";
import { changePassword } from "@/server/auth/authenticate";
import { revokeAllSessions } from "@/server/auth/sessions";
import { audit } from "@/server/audit";
import { db } from "@/lib/db";
import { updateSelfProfile, saveEmergencyContact, deleteEmergencyContact } from "@/server/services/employees";
import { selfProfileSchema, emergencyContactSchema } from "@/lib/validation/employee";
import { changePasswordSchema } from "@/lib/validation/account";

export async function changePasswordAction(raw: z.input<typeof changePasswordSchema>) {
  return runAction(changePasswordSchema, raw, (i, ctx) => changePassword(ctx, i.currentPassword, i.newPassword, ctx.sessionId), { message: "Password changed. Other sessions were signed out." });
}

export async function signOutOtherSessionsAction() {
  return runAction(z.object({}), {}, async (_i, ctx) => {
    const n = await revokeAllSessions(ctx.userId, ctx.sessionId);
    await audit(db, ctx, { category: "SECURITY", action: "SESSIONS_REVOKED", entityType: "User", entityId: ctx.userId, summary: `Signed out ${n} other session(s)` });
    return n;
  }, { message: "Other sessions signed out." });
}

export async function updateSelfProfileAction(raw: z.input<typeof selfProfileSchema>) {
  return runAction(selfProfileSchema, raw, (i, ctx) => updateSelfProfile(ctx, i), { permission: "profile.update_self", message: "Profile updated" });
}

export async function saveEmergencyContactAction(raw: z.input<typeof emergencyContactSchema>) {
  return runAction(emergencyContactSchema, raw, (i, ctx) => saveEmergencyContact(ctx, i), { message: "Emergency contact saved" });
}

export async function deleteEmergencyContactAction(id: string) {
  return runAction(z.string().uuid(), id, (i, ctx) => deleteEmergencyContact(ctx, i), { message: "Emergency contact removed" });
}
