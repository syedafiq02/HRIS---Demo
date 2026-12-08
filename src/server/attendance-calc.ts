/**
 * Pure attendance calculations (no I/O) so the rules are unit-testable.
 */
import { addDaysISO, type ISODate, minutesBetween, zonedInstant } from "@/lib/time";

export type ShiftRule = {
  startTime: string; // HH:mm
  endTime: string; // HH:mm (earlier than start = ends next day)
  breakMinutes: number;
  graceMinutes: number;
  halfDayMinutes: number; // worked below this = HALF_DAY
};

export type DayContext = {
  workDate: ISODate;
  shift: ShiftRule | null; // null = rest day
  isHoliday: boolean;
  hasHalfDayLeave?: boolean;
};

export type CalcSettings = { minOvertimeMinutes: number; breakDeductAfterMinutes: number };

export type AttendanceComputation = {
  scheduledStart: Date | null;
  scheduledEnd: Date | null;
  workedMinutes: number;
  breakMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  status: "PRESENT" | "LATE" | "HALF_DAY" | "ABSENT";
};

export function scheduledWindow(workDate: ISODate, shift: ShiftRule): { start: Date; end: Date } {
  const start = zonedInstant(workDate, shift.startTime);
  const endDate = shift.endTime <= shift.startTime ? addDaysISO(workDate, 1) : workDate;
  return { start, end: zonedInstant(endDate, shift.endTime) };
}

export function computeAttendance(day: DayContext, clockIn: Date | null, clockOut: Date | null, settings: CalcSettings): AttendanceComputation {
  const window = day.shift ? scheduledWindow(day.workDate, day.shift) : null;
  const base: AttendanceComputation = {
    scheduledStart: window?.start ?? null,
    scheduledEnd: window?.end ?? null,
    workedMinutes: 0,
    breakMinutes: 0,
    lateMinutes: 0,
    earlyLeaveMinutes: 0,
    overtimeMinutes: 0,
    status: "ABSENT",
  };
  if (!clockIn) return base;

  const offDay = !day.shift || day.isHoliday;
  let late = 0;
  if (window && !offDay) {
    const lateBy = minutesBetween(window.start, clockIn);
    if (lateBy > (day.shift?.graceMinutes ?? 0)) late = lateBy;
  }
  if (!clockOut) return { ...base, lateMinutes: late, status: late > 0 ? "LATE" : "PRESENT" };

  const span = Math.max(0, minutesBetween(clockIn, clockOut));
  const breakMins = span > settings.breakDeductAfterMinutes ? (day.shift?.breakMinutes ?? 60) : 0;
  const worked = Math.max(0, span - breakMins);

  let overtime = 0;
  let early = 0;
  if (offDay) {
    overtime = worked >= settings.minOvertimeMinutes ? worked : 0;
  } else if (window) {
    const after = minutesBetween(window.end, clockOut);
    overtime = after >= settings.minOvertimeMinutes ? after : 0;
    early = Math.max(0, minutesBetween(clockOut, window.end));
  }

  let status: AttendanceComputation["status"] = late > 0 ? "LATE" : "PRESENT";
  if (!offDay && !day.hasHalfDayLeave && day.shift && worked < day.shift.halfDayMinutes) status = "HALF_DAY";

  return { ...base, workedMinutes: worked, breakMinutes: breakMins, lateMinutes: late, earlyLeaveMinutes: early, overtimeMinutes: overtime, status };
}

/** Employment Act 1955 s.60A(3) minimum overtime multipliers. */
export function overtimeMultiplier(dayType: "NORMAL" | "REST_DAY" | "PUBLIC_HOLIDAY"): number {
  return dayType === "PUBLIC_HOLIDAY" ? 3 : dayType === "REST_DAY" ? 2 : 1.5;
}
