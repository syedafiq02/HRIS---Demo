"use server";

import { z } from "zod";
import { runAction } from "@/server/action";
import { uuid } from "@/lib/validation/common";
import { openPeriodSchema, reverseRunSchema, ruleVersionSchema, runActionSchema, salaryComponentSchema, variableItemSchema, ytdOpeningSchema } from "@/lib/validation/payroll";
import {
  approveRun,
  createRuleVersion,
  createRun,
  deleteVariableItem,
  deleteYtdOpening,
  lockPayrollRun,
  markRunPaid,
  openPeriod,
  recalculateRun,
  returnRun,
  reverseRun,
  saveSalaryComponent,
  saveVariableItem,
  saveYtdOpening,
  submitRun,
  verifyRuleVersion,
} from "@/server/services/payroll";

const idOnly = z.object({ id: uuid });

export async function openPeriodAction(raw: z.input<typeof openPeriodSchema>) {
  return runAction(openPeriodSchema, raw, (i, ctx) => openPeriod(ctx, i.year, i.month).then((p) => p.id), { permission: "payroll.process", message: "Payroll period opened" });
}
export async function createRunAction(raw: { id: string }) {
  return runAction(idOnly, raw, (i, ctx) => createRun(ctx, i.id).then((r) => r.id), { permission: "payroll.process", message: "Payroll calculated" });
}
export async function recalculateRunAction(raw: { id: string }) {
  return runAction(idOnly, raw, (i, ctx) => recalculateRun(ctx, i.id), { permission: "payroll.process", message: "Payroll recalculated" });
}
export async function submitRunAction(raw: { id: string }) {
  return runAction(idOnly, raw, (i, ctx) => submitRun(ctx, i.id), { permission: "payroll.process", message: "Submitted for approval" });
}
export async function returnRunAction(raw: z.input<typeof runActionSchema>) {
  return runAction(runActionSchema, raw, (i, ctx) => returnRun(ctx, i.id, i.note), { permission: "payroll.approve", message: "Returned to draft" });
}
export async function approveRunAction(raw: { id: string }) {
  return runAction(idOnly, raw, (i, ctx) => approveRun(ctx, i.id), { permission: "payroll.approve", message: "Payroll approved; payslips published" });
}
export async function markPaidAction(raw: { id: string }) {
  return runAction(idOnly, raw, (i, ctx) => markRunPaid(ctx, i.id), { permission: "payroll.approve", message: "Marked as paid" });
}
export async function lockRunAction(raw: { id: string }) {
  return runAction(idOnly, raw, (i, ctx) => lockPayrollRun(ctx, i.id), { permission: "payroll.approve", message: "Payroll locked" });
}
export async function reverseRunAction(raw: z.input<typeof reverseRunSchema>) {
  return runAction(reverseRunSchema, raw, (i, ctx) => reverseRun(ctx, i.id, i.reason).then((r) => r.id), { permission: "payroll.approve", message: "Payroll reversed; period reopened" });
}
export async function saveVariableItemAction(raw: z.input<typeof variableItemSchema>) {
  return runAction(variableItemSchema, raw, (i, ctx) => saveVariableItem(ctx, i).then((v) => v.id), { permission: "payroll.process", message: "Item added" });
}
export async function deleteVariableItemAction(raw: { id: string }) {
  return runAction(idOnly, raw, (i, ctx) => deleteVariableItem(ctx, i.id), { permission: "payroll.process", message: "Item removed" });
}
export async function saveYtdOpeningAction(raw: z.input<typeof ytdOpeningSchema>) {
  return runAction(ytdOpeningSchema, raw, (i, ctx) => saveYtdOpening(ctx, i).then((r) => r.id), { permission: "payroll.process", message: "Year-to-date figures saved" });
}
export async function deleteYtdOpeningAction(raw: { id: string }) {
  return runAction(idOnly, raw, (i, ctx) => deleteYtdOpening(ctx, i.id), { permission: "payroll.process", message: "Year-to-date figures removed" });
}
export async function saveComponentAction(raw: z.input<typeof salaryComponentSchema>) {
  return runAction(salaryComponentSchema, raw, (i, ctx) => saveSalaryComponent(ctx, i).then((c) => c.id), { permission: "payroll.configure", message: "Component saved" });
}
export async function createRuleVersionAction(raw: z.input<typeof ruleVersionSchema>) {
  return runAction(ruleVersionSchema, raw, (i, ctx) => createRuleVersion(ctx, i).then((v) => v.id), { permission: "payroll.configure", message: "Rule version created (unverified)" });
}
export async function verifyRuleVersionAction(raw: { id: string }) {
  return runAction(idOnly, raw, (i, ctx) => verifyRuleVersion(ctx, i.id), { permission: "payroll.configure", message: "Marked as verified" });
}
