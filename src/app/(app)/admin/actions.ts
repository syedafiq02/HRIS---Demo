"use server";

import { z } from "zod";
import { runAction } from "@/server/action";
import { uuid } from "@/lib/validation/common";
import { adminResetPassword, deleteRole, revokeUserSessions, roleSchema, saveRole, saveUser, unlockUser, userSchema } from "@/server/services/admin";
import { departmentSchema, positionSchema, saveDepartment, savePosition } from "@/server/services/organization";
import { companySchema, SETTINGS_SCHEMAS, updateCompany, updateSetting, type SettingKey } from "@/server/services/settings";

const idInput = z.object({ id: uuid });

export async function saveUserAction(raw: z.input<typeof userSchema>) {
  return runAction(userSchema, raw, (i, ctx) => saveUser(ctx, i).then((r) => ({ id: r.id, tempPassword: r.tempPassword })), { permission: "user.manage", message: "User saved" });
}
export async function resetPasswordAction(raw: { id: string }) {
  return runAction(idInput, raw, (i, ctx) => adminResetPassword(ctx, i.id), { permission: "user.manage", message: "Temporary password issued" });
}
export async function unlockUserAction(raw: { id: string }) {
  return runAction(idInput, raw, (i, ctx) => unlockUser(ctx, i.id), { permission: "user.manage", message: "Account unlocked" });
}
export async function revokeSessionsAction(raw: { id: string }) {
  return runAction(idInput, raw, (i, ctx) => revokeUserSessions(ctx, i.id).then(() => undefined), { permission: "user.manage", message: "Sessions signed out" });
}

export async function saveRoleAction(raw: z.input<typeof roleSchema>) {
  return runAction(roleSchema, raw, (i, ctx) => saveRole(ctx, i).then((r) => r.id), { permission: "role.manage", message: "Role saved" });
}
export async function deleteRoleAction(raw: { id: string }) {
  return runAction(idInput, raw, (i, ctx) => deleteRole(ctx, i.id), { permission: "role.manage", message: "Role deleted" });
}

export async function saveDepartmentAction(raw: z.input<typeof departmentSchema>) {
  return runAction(departmentSchema, raw, (i, ctx) => saveDepartment(ctx, i).then((d) => d.id), { permission: "org.manage", message: "Department saved" });
}
export async function savePositionAction(raw: z.input<typeof positionSchema>) {
  return runAction(positionSchema, raw, (i, ctx) => savePosition(ctx, i).then((p) => p.id), { permission: "org.manage", message: "Position saved" });
}

export async function updateCompanyAction(raw: z.input<typeof companySchema>) {
  return runAction(companySchema, raw, (i, ctx) => updateCompany(ctx, i).then(() => undefined), { permission: "settings.manage", message: "Company profile saved" });
}

const settingInput = z.object({ key: z.enum(Object.keys(SETTINGS_SCHEMAS) as [SettingKey, ...SettingKey[]]), value: z.record(z.string(), z.unknown()) });
export async function updateSettingAction(raw: z.input<typeof settingInput>) {
  return runAction(settingInput, raw, (i, ctx) => updateSetting(ctx, i.key, i.value).then(() => undefined), { permission: "settings.manage", message: "Settings saved" });
}
