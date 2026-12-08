import { isISODate } from "./time";

type SP = Record<string, string | string[] | undefined>;

/** Read a single string param (first value), trimmed and length-limited. */
export function sp(params: SP, key: string, max = 100): string | undefined {
  const v = params[key];
  const s = (Array.isArray(v) ? v[0] : v)?.trim();
  return s ? s.slice(0, max) : undefined;
}
export function spDate(params: SP, key: string): string | undefined {
  const v = sp(params, key, 10);
  return v && isISODate(v) ? v : undefined;
}
export function spPage(params: SP): number {
  const n = Number(sp(params, "page", 6));
  return Number.isInteger(n) && n > 0 ? n : 1;
}
export function spUuid(params: SP, key: string): string | undefined {
  const v = sp(params, key, 36);
  return v && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined;
}
export function spEnum<T extends string>(params: SP, key: string, allowed: readonly T[]): T | undefined {
  const v = sp(params, key, 40);
  return v && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
}
/** Flatten for pager/query-string reuse. */
export function flat(params: SP): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(params).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
}
