import { describe, expect, it } from "vitest";
import { computeAttendance, overtimeMultiplier, scheduledWindow, type ShiftRule } from "@/server/attendance-calc";
import { minutesBetween, zonedInstant } from "@/lib/time";

const OFFICE: ShiftRule = { startTime: "09:00", endTime: "18:00", breakMinutes: 60, graceMinutes: 10, halfDayMinutes: 240 };
const NIGHT: ShiftRule = { startTime: "22:00", endTime: "06:00", breakMinutes: 60, graceMinutes: 5, halfDayMinutes: 240 };
const SETTINGS = { minOvertimeMinutes: 30, breakDeductAfterMinutes: 300 };
const D = "2026-06-10"; // a Wednesday
const at = (hhmm: string, date = D) => zonedInstant(date, hhmm);
const day = (over: Partial<Parameters<typeof computeAttendance>[0]> = {}) => ({ workDate: D, shift: OFFICE, isHoliday: false, ...over });

describe("scheduled window (Malaysia time)", () => {
  it("09:00–18:00 MYT is 01:00–10:00 UTC", () => {
    const w = scheduledWindow(D, OFFICE);
    expect(w.start.toISOString()).toBe("2026-06-10T01:00:00.000Z");
    expect(w.end.toISOString()).toBe("2026-06-10T10:00:00.000Z");
  });

  it("an end time before the start time is an overnight shift ending the next day", () => {
    const w = scheduledWindow(D, NIGHT);
    expect(minutesBetween(w.start, w.end)).toBe(480);
    expect(w.end.toISOString()).toBe("2026-06-10T22:00:00.000Z");
  });
});

describe("computeAttendance", () => {
  it("no clock-in is ABSENT", () => {
    expect(computeAttendance(day(), null, null, SETTINGS).status).toBe("ABSENT");
  });

  it("on time with a short stay-back: PRESENT, break deducted, no overtime below the minimum", () => {
    const r = computeAttendance(day(), at("08:55"), at("18:05"), SETTINGS);
    expect(r).toMatchObject({ status: "PRESENT", lateMinutes: 0, earlyLeaveMinutes: 0, overtimeMinutes: 0, breakMinutes: 60, workedMinutes: 490 });
  });

  it("arrival within the grace period is not late", () => {
    expect(computeAttendance(day(), at("09:08"), at("18:00"), SETTINGS)).toMatchObject({ status: "PRESENT", lateMinutes: 0 });
  });

  it("arrival after the grace period counts all minutes late", () => {
    expect(computeAttendance(day(), at("09:15"), at("18:00"), SETTINGS)).toMatchObject({ status: "LATE", lateMinutes: 15 });
  });

  it("an open record (clocked in, not out) still reports lateness", () => {
    expect(computeAttendance(day(), at("09:20"), null, SETTINGS)).toMatchObject({ status: "LATE", lateMinutes: 20, workedMinutes: 0 });
  });

  it("leaving early records early-leave minutes and short days become HALF_DAY", () => {
    const r = computeAttendance(day(), at("09:00"), at("12:00"), SETTINGS);
    expect(r).toMatchObject({ status: "HALF_DAY", earlyLeaveMinutes: 360, workedMinutes: 180, breakMinutes: 0 });
  });

  it("an approved half-day leave prevents the HALF_DAY status", () => {
    expect(computeAttendance(day({ hasHalfDayLeave: true }), at("09:00"), at("13:00"), SETTINGS).status).toBe("PRESENT");
  });

  it("time after the shift end at or above the minimum is overtime", () => {
    expect(computeAttendance(day(), at("09:00"), at("19:30"), SETTINGS).overtimeMinutes).toBe(90);
    expect(computeAttendance(day(), at("09:00"), at("18:29"), SETTINGS).overtimeMinutes).toBe(0);
  });

  it("work on a rest day is all overtime and never late", () => {
    const r = computeAttendance(day({ shift: null }), at("10:00"), at("14:00"), SETTINGS);
    expect(r).toMatchObject({ status: "PRESENT", overtimeMinutes: 240, lateMinutes: 0, scheduledStart: null });
  });

  it("work on a public holiday is overtime even with a scheduled shift", () => {
    const r = computeAttendance(day({ isHoliday: true }), at("11:00"), at("17:00"), SETTINGS);
    expect(r).toMatchObject({ status: "PRESENT", lateMinutes: 0, overtimeMinutes: 300, workedMinutes: 300 });
  });

  it("handles an overnight shift across midnight", () => {
    const r = computeAttendance(day({ shift: NIGHT }), at("22:00"), at("06:45", "2026-06-11"), SETTINGS);
    expect(r).toMatchObject({ status: "PRESENT", workedMinutes: 465, overtimeMinutes: 45, earlyLeaveMinutes: 0 });
  });

  it("a clock-out before the clock-in never produces negative time", () => {
    const r = computeAttendance(day(), at("10:00"), at("09:00"), SETTINGS);
    expect(r.workedMinutes).toBe(0);
  });
});

describe("overtime multipliers (Employment Act s.60A(3))", () => {
  it("1.5× normal day, 2× rest day, 3× public holiday", () => {
    expect([overtimeMultiplier("NORMAL"), overtimeMultiplier("REST_DAY"), overtimeMultiplier("PUBLIC_HOLIDAY")]).toEqual([1.5, 2, 3]);
  });
});
