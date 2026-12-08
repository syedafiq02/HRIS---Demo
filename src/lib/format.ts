/** Display formatting shared by server and client components (en-MY, MYR, Asia/Kuala_Lumpur). */
const TZ = "Asia/Kuala_Lumpur";

type Num = number | string | { toString(): string } | null | undefined;
const n = (v: Num) => (v === null || v === undefined ? 0 : Number(v.toString()));

const myr = new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR", minimumFractionDigits: 2 });
const plain2 = new Intl.NumberFormat("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const int = new Intl.NumberFormat("en-MY");

export const fmtMoney = (v: Num) => myr.format(n(v));
export const fmtAmount = (v: Num) => plain2.format(n(v));
export const fmtInt = (v: Num) => int.format(n(v));
export const fmtNum = (v: Num, digits = 1) => new Intl.NumberFormat("en-MY", { maximumFractionDigits: digits }).format(n(v));
export const fmtPct = (v: Num, digits = 0) => `${fmtNum(v, digits)}%`;

function toDate(v: Date | string): Date {
  if (v instanceof Date) return v;
  // Plain ISO business dates are calendar dates — display them without timezone shifts.
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : new Date(v);
}
const isDateOnly = (v: Date | string) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Calendar date stored at UTC midnight (DB `date` columns) → "07 Dec 2026". */
export function fmtDate(v: Date | string | null | undefined): string {
  if (!v) return "—";
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(toDate(v));
}
/** Instant → company local date-time. */
export function fmtDateTime(v: Date | string | null | undefined): string {
  if (!v) return "—";
  if (isDateOnly(v)) return fmtDate(v);
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ }).format(toDate(v));
}
/** Instant → company local "HH:mm". */
export function fmtTime(v: Date | string | null | undefined): string {
  if (!v) return "—";
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ }).format(toDate(v));
}
export function fmtMonth(year: number, month: number): string {
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
}
export function fmtMinutes(min: number | null | undefined): string {
  if (!min) return "0h";
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}
export function relativeTime(v: Date | string): string {
  const diff = (Date.now() - toDate(v).getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} d ago`;
  return fmtDate(toDate(v).toISOString().slice(0, 10));
}
/** "PENDING_MANAGER" → "Pending manager" */
export function humanize(v: string | null | undefined): string {
  if (!v) return "—";
  const s = v.replace(/_/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");
}
