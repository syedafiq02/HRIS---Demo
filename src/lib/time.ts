import { TZDate } from "@date-fns/tz";

/**
 * Time conventions
 * ─────────────────
 * • Company timezone: Asia/Kuala_Lumpur (UTC+08:00, no DST).
 * • Instants (clock-in, approvals…) are stored as UTC timestamps, always taken from the
 *   server clock — never from the browser.
 * • Business dates (work date, leave dates…) are PostgreSQL DATE columns. In application
 *   code they are ISO strings "YYYY-MM-DD"; Prisma maps them to Date at 00:00 UTC.
 */
export const COMPANY_TZ = "Asia/Kuala_Lumpur";

export type ISODate = string; // YYYY-MM-DD

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isISODate(v: string): boolean {
  if (!ISO_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** DATE column value → "YYYY-MM-DD". */
export function fromDbDate(d: Date): ISODate {
  return d.toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" → Date suitable for a DATE column. */
export function toDbDate(iso: ISODate): Date {
  if (!isISODate(iso)) throw new Error(`Invalid date: ${iso}`);
  return new Date(`${iso}T00:00:00Z`);
}

/** Today's business date in the company timezone. */
export function todayISO(now: Date = new Date(), tz = COMPANY_TZ): ISODate {
  const z = new TZDate(now.getTime(), tz);
  return `${z.getFullYear()}-${pad(z.getMonth() + 1)}-${pad(z.getDate())}`;
}

/** The company-local business date of an instant. */
export function businessDateOf(instant: Date, tz = COMPANY_TZ): ISODate {
  return todayISO(instant, tz);
}

/** Combine a business date and "HH:mm" wall-clock time in the company timezone into a UTC instant. */
export function zonedInstant(date: ISODate, hhmm: string, tz = COMPANY_TZ): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  const z = new TZDate(y, m - 1, d, hh, mm, 0, tz);
  return new Date(z.getTime());
}

/** Wall-clock "HH:mm" of an instant in the company timezone. */
export function localTime(instant: Date, tz = COMPANY_TZ): string {
  const z = new TZDate(instant.getTime(), tz);
  return `${pad(z.getHours())}:${pad(z.getMinutes())}`;
}

export function addDaysISO(date: ISODate, days: number): ISODate {
  const d = toDbDate(date);
  d.setUTCDate(d.getUTCDate() + days);
  return fromDbDate(d);
}

/** ISO weekday 1 (Mon) … 7 (Sun) of a business date. */
export function isoWeekday(date: ISODate): number {
  const dow = toDbDate(date).getUTCDay();
  return dow === 0 ? 7 : dow;
}

export function eachDate(start: ISODate, end: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let d = start; d <= end; d = addDaysISO(d, 1)) out.push(d);
  return out;
}

export function daysBetweenInclusive(start: ISODate, end: ISODate): number {
  return Math.round((toDbDate(end).getTime() - toDbDate(start).getTime()) / 86_400_000) + 1;
}

export function monthBounds(year: number, month: number): { start: ISODate; end: ISODate } {
  const start = `${year}-${pad(month)}-01`;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { start, end: `${year}-${pad(month)}-${pad(last)}` };
}

/** Whole months of service between two dates. */
export function monthsBetween(from: ISODate, to: ISODate): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  let months = (ty - fy) * 12 + (tm - fm);
  if (td < fd) months -= 1;
  return Math.max(0, months);
}

/** Age in whole years at a given date. */
export function ageAt(dob: ISODate, at: ISODate): number {
  const [by, bm, bd] = dob.split("-").map(Number);
  const [ay, am, ad] = at.split("-").map(Number);
  let age = ay - by;
  if (am < bm || (am === bm && ad < bd)) age -= 1;
  return age;
}

export function minutesBetween(a: Date, b: Date): number {
  return Math.floor((b.getTime() - a.getTime()) / 60_000);
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
