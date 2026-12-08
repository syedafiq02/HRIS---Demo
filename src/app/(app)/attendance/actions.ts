"use server";

import { z } from "zod";
import { runAction } from "@/server/action";
import { decisionInput, uuid } from "@/lib/validation/common";
import { clockInSchema, correctionSchema, hrAdjustmentSchema, overtimeRequestSchema, shiftSchema, scheduleSchema, holidaySchema, shiftAssignmentSchema } from "@/lib/validation/attendance";
import {
  assignShift, cancelOvertime, clockIn, clockOut, decideOvertime, deleteHoliday, hrAdjustAttendance, requestCorrection, requestOvertime, reviewCorrection, saveHoliday, saveSchedule, saveShift,
} from "@/server/services/attendance";

// Clock events always use the server's clock — no time is accepted from the browser.
export async function clockInAction(raw: z.input<typeof clockInSchema>) {
  return runAction(clockInSchema, raw, async (i, ctx) => { await clockIn(ctx, i.workMode); }, { permission: "attendance.clock", message: "Clocked in" });
}
export async function clockOutAction() {
  return runAction(z.object({}), {}, async (_i, ctx) => { await clockOut(ctx); }, { permission: "attendance.clock", message: "Clocked out" });
}
export async function requestCorrectionAction(raw: z.input<typeof correctionSchema>) {
  return runAction(correctionSchema, raw, async (i, ctx) => { await requestCorrection(ctx, i); }, { permission: "attendance.clock", message: "Correction submitted for review" });
}
export async function reviewCorrectionAction(raw: z.input<typeof decisionInput>) {
  return runAction(decisionInput, raw, async (i, ctx) => { await reviewCorrection(ctx, i.id, i.approve, i.comment ?? null); }, { message: "Correction reviewed" });
}
export async function hrAdjustAction(raw: z.input<typeof hrAdjustmentSchema>) {
  return runAction(hrAdjustmentSchema, raw, async (i, ctx) => { await hrAdjustAttendance(ctx, i); }, { permission: "attendance.manage", message: "Attendance adjusted" });
}
export async function requestOvertimeAction(raw: z.input<typeof overtimeRequestSchema>) {
  return runAction(overtimeRequestSchema, raw, async (i, ctx) => { await requestOvertime(ctx, i); }, { permission: "overtime.request", message: "Overtime claim submitted" });
}
export async function decideOvertimeAction(raw: z.input<typeof decisionInput>) {
  return runAction(decisionInput, raw, async (i, ctx) => { await decideOvertime(ctx, i.id, i.approve, i.comment ?? null); }, { message: "Overtime decision recorded" });
}
export async function cancelOvertimeAction(id: string) {
  return runAction(uuid, id, async (i, ctx) => { await cancelOvertime(ctx, i); }, { message: "Overtime claim cancelled" });
}
export async function saveShiftAction(raw: z.input<typeof shiftSchema>) {
  return runAction(shiftSchema, raw, async (i, ctx) => { await saveShift(ctx, i); }, { permission: "attendance.configure", message: "Shift saved" });
}
export async function saveScheduleAction(raw: z.input<typeof scheduleSchema>) {
  return runAction(scheduleSchema, raw, async (i, ctx) => { await saveSchedule(ctx, i); }, { permission: "attendance.configure", message: "Schedule saved" });
}
export async function saveHolidayAction(raw: z.input<typeof holidaySchema>) {
  return runAction(holidaySchema, raw, async (i, ctx) => { await saveHoliday(ctx, i); }, { permission: "attendance.configure", message: "Holiday saved" });
}
export async function deleteHolidayAction(id: string) {
  return runAction(uuid, id, async (i, ctx) => { await deleteHoliday(ctx, i); }, { permission: "attendance.configure", message: "Holiday removed" });
}
export async function assignShiftAction(raw: z.input<typeof shiftAssignmentSchema>) {
  return runAction(shiftAssignmentSchema, raw, async (i, ctx) => { await assignShift(ctx, i); }, { permission: ["attendance.manage", "attendance.configure"], message: "Shift assigned" });
}
