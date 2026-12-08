/**
 * Money handling: all payroll arithmetic is performed in integer sen (1/100 MYR) to avoid
 * floating-point error. Values cross the DB boundary as Decimal(14,2).
 */
export type Sen = number;

type DecimalLike = { toString(): string } | number | string;

/** Decimal/number/string ringgit → integer sen (half-up at the 3rd decimal). */
export function toSen(v: DecimalLike | null | undefined): Sen {
  if (v === null || v === undefined) return 0;
  const s = typeof v === "number" ? v.toFixed(4) : v.toString();
  const neg = s.trim().startsWith("-");
  const [int, frac = ""] = s.replace("-", "").trim().split(".");
  const f = (frac + "000").slice(0, 3);
  let sen = Number(int) * 100 + Number(f.slice(0, 2));
  if (Number(f[2]) >= 5) sen += 1;
  return neg ? -sen : sen;
}

/** Integer sen → "1234.56" string for Decimal columns. */
export function senToDecimalString(sen: Sen): string {
  const neg = sen < 0;
  const abs = Math.abs(Math.round(sen));
  const s = `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
  return neg ? `-${s}` : s;
}

export function senToNumber(sen: Sen): number {
  return Math.round(sen) / 100;
}

/** Multiply sen by a rate expressed in basis points (1% = 100 bps). Returns exact fractional sen. */
export function applyBps(sen: Sen, bps: number): number {
  return (sen * bps) / 10_000;
}

/** Round fractional sen up to the next whole ringgit. */
export function ceilToRinggit(fracSen: number): Sen {
  return Math.ceil(Math.round(fracSen * 1e6) / 1e6 / 100) * 100;
}

/** Round fractional sen to the nearest multiple of `step` sen (half-up). */
export function roundToStep(fracSen: number, step: number): Sen {
  const q = Math.round((fracSen / step) * 1e6) / 1e6;
  return Math.floor(q + 0.5) * step;
}

/** Round fractional sen up to the next multiple of `step` sen. */
export function ceilToStep(fracSen: number, step: number): Sen {
  const q = Math.round((fracSen / step) * 1e6) / 1e6;
  return Math.ceil(q) * step;
}

export function roundSen(fracSen: number): Sen {
  return Math.round(Math.round(fracSen * 1e6) / 1e6);
}

const formatters = new Map<string, Intl.NumberFormat>();

export function formatMoney(v: DecimalLike | null | undefined, currency = "MYR", locale = "en-MY"): string {
  const n = typeof v === "number" ? v : v == null ? 0 : Number(v.toString());
  const k = `${currency}|${locale}`;
  let f = formatters.get(k);
  if (!f) {
    f = new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: 2 });
    formatters.set(k, f);
  }
  return f.format(n);
}

export function formatSen(sen: Sen, currency = "MYR"): string {
  return formatMoney(senToNumber(sen), currency);
}
