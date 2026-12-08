/**
 * Malaysian statutory contribution & MTD (PCB) engine.
 *
 * Pure functions, integer-sen arithmetic. Every rate, ceiling, band and relief comes from a
 * versioned parameter object (statutory_rule_versions.parameters), never from constants in
 * this file, so legislative changes are handled by adding a new rule version with an
 * effective date — historical payroll keeps the version it was calculated with.
 *
 * Methodologies implemented:
 *  • EPF  — Third Schedule wage-band method: contribution = rate × upper limit of the wage band,
 *           rounded up to the next ringgit; exact wage × rate (rounded up) above the band table.
 *  • SOCSO/EIS — wage-band table method: contribution = rate × band mid-point (capped at the
 *           wage ceiling), rounded to the nearest 5 sen.
 *           An official band table may be supplied instead (`table`), which then takes precedence.
 *  • PCB  — LHDN "Computerised Calculation Method" for Monthly Tax Deduction, including the
 *           additional-remuneration (bonus) formula, EPF relief cap with K2 estimation,
 *           category 1/2/3 reliefs & rebates, zakat offset and non-resident flat rate.
 */
import { z } from "zod";
import { applyBps, ceilToRinggit, ceilToStep, roundToStep, type Sen } from "@/lib/money";

// ─────────────────────────── Parameter schemas ───────────────────────────

const citizenship = z.enum(["CITIZEN", "PERMANENT_RESIDENT", "NON_CITIZEN"]);

const bandTableRow = z.object({ fromSen: z.number().int(), toSen: z.number().int(), employeeSen: z.number().int(), employerSen: z.number().int() });

export const epfParamsSchema = z.object({
  categories: z
    .array(
      z.object({
        key: z.string(),
        label: z.string(),
        citizenship: z.array(citizenship).min(1),
        minAge: z.number().int().nullable(),
        maxAge: z.number().int().nullable(),
        employeeRateBps: z.number().int().min(0),
        employerRateBps: z.number().int().min(0),
        employerRateAboveThresholdBps: z.number().int().min(0),
        thresholdSen: z.number().int().min(0),
      }),
    )
    .min(1),
  nilBelowSen: z.number().int().min(0), // wages up to this amount: no contribution
  bandWidthSen: z.number().int().positive(), // band width up to switchBandWidthAtSen
  switchBandWidthAtSen: z.number().int().positive(),
  bandWidthAboveSen: z.number().int().positive(),
  bandTableUpToSen: z.number().int().positive(), // above this: exact wage × rate
});

const socsoCategory = z.object({
  key: z.string(),
  label: z.string(),
  citizenship: z.array(citizenship).min(1),
  minAge: z.number().int().nullable(),
  maxAge: z.number().int().nullable(),
  employeeRateBps: z.number().int().min(0),
  employerRateBps: z.number().int().min(0),
});

export const socsoParamsSchema = z.object({
  wageCeilingSen: z.number().int().positive(),
  lowBandUpperLimitsSen: z.array(z.number().int().positive()), // irregular small bands
  bandWidthSen: z.number().int().positive(), // regular band width afterwards
  roundingStepSen: z.number().int().positive(),
  categories: z.array(socsoCategory).min(1),
  table: z.record(z.string(), z.array(bandTableRow)).optional(), // per category key — official table override
});

export const eisParamsSchema = z.object({
  wageCeilingSen: z.number().int().positive(),
  lowBandUpperLimitsSen: z.array(z.number().int().positive()),
  bandWidthSen: z.number().int().positive(),
  roundingStepSen: z.number().int().positive(),
  employeeRateBps: z.number().int().min(0),
  employerRateBps: z.number().int().min(0),
  minAge: z.number().int(),
  maxAge: z.number().int(), // inclusive; not covered from maxAge + 1
  eligibleCitizenship: z.array(citizenship).min(1),
  table: z.array(bandTableRow).optional(),
});

export const pcbParamsSchema = z.object({
  brackets: z.array(z.object({ fromSen: z.number().int().min(0), rateBps: z.number().int().min(0) })).min(1),
  reliefs: z.object({
    individualSen: z.number().int(),
    spouseSen: z.number().int(),
    childSen: z.number().int(),
    disabledIndividualSen: z.number().int(),
    disabledSpouseSen: z.number().int(),
    epfCapSen: z.number().int(),
  }),
  rebate: z.object({ thresholdSen: z.number().int(), individualSen: z.number().int(), spouseSen: z.number().int() }),
  nonResidentRateBps: z.number().int(),
  minimumDeductionSen: z.number().int().min(0),
  roundingStepSen: z.number().int().positive(),
});

export type EpfParams = z.infer<typeof epfParamsSchema>;
export type SocsoParams = z.infer<typeof socsoParamsSchema>;
export type EisParams = z.infer<typeof eisParamsSchema>;
export type PcbParams = z.infer<typeof pcbParamsSchema>;
export type CitizenshipKind = z.infer<typeof citizenship>;

export type StatutoryPerson = {
  age: number;
  citizenship: CitizenshipKind;
};

function matches(cat: { citizenship: CitizenshipKind[]; minAge: number | null; maxAge: number | null }, p: StatutoryPerson) {
  return cat.citizenship.includes(p.citizenship) && (cat.minAge === null || p.age >= cat.minAge) && (cat.maxAge === null || p.age <= cat.maxAge);
}

// ─────────────────────────── EPF / KWSP ───────────────────────────

export type ContributionResult = {
  employeeSen: Sen;
  employerSen: Sen;
  wageSen: Sen;
  basisSen: Sen; // the wage figure the rate was applied to
  category: string | null;
  note?: string;
};

export function epfBandUpperLimit(wageSen: Sen, p: EpfParams): Sen {
  const width = wageSen <= p.switchBandWidthAtSen ? p.bandWidthSen : p.bandWidthAboveSen;
  if (wageSen <= p.switchBandWidthAtSen) return Math.ceil(wageSen / width) * width;
  const over = wageSen - p.switchBandWidthAtSen;
  return p.switchBandWidthAtSen + Math.ceil(over / width) * width;
}

export function calculateEpf(
  wageSen: Sen,
  person: StatutoryPerson,
  p: EpfParams,
  opts: { employeeRateBpsOverride?: number | null } = {},
): ContributionResult {
  const cat = p.categories.find((c) => matches(c, person));
  if (!cat) return { employeeSen: 0, employerSen: 0, wageSen, basisSen: 0, category: null, note: "No EPF category applies" };
  if (wageSen <= p.nilBelowSen) return { employeeSen: 0, employerSen: 0, wageSen, basisSen: 0, category: cat.key };

  const employerBps = wageSen > cat.thresholdSen ? cat.employerRateAboveThresholdBps : cat.employerRateBps;
  const employeeBps = opts.employeeRateBpsOverride ?? cat.employeeRateBps;
  const basis = wageSen <= p.bandTableUpToSen ? epfBandUpperLimit(wageSen, p) : wageSen;
  return {
    employeeSen: ceilToRinggit(applyBps(basis, employeeBps)),
    employerSen: ceilToRinggit(applyBps(basis, employerBps)),
    wageSen,
    basisSen: basis,
    category: cat.key,
  };
}

// ─────────────────────────── SOCSO / EIS band helpers ───────────────────────────

/** Returns [lower, upper] of the contribution band containing the wage (wage capped at ceiling). */
export function wageBand(wageSen: Sen, lowUpperLimits: number[], width: number, ceiling: number): [Sen, Sen] {
  const w = Math.min(Math.max(wageSen, 1), ceiling);
  let lower = 0;
  for (const upper of lowUpperLimits) {
    if (w <= upper) return [lower, upper];
    lower = upper;
  }
  const upper = lower + Math.ceil((w - lower) / width) * width;
  return [upper - width, Math.min(upper, ceiling)];
}

function lookupTable(rows: z.infer<typeof bandTableRow>[] | undefined, wageSen: Sen) {
  if (!rows?.length) return null;
  const sorted = [...rows].sort((a, b) => a.fromSen - b.fromSen);
  return sorted.find((r) => wageSen >= r.fromSen && wageSen <= r.toSen) ?? (wageSen > sorted[sorted.length - 1].toSen ? sorted[sorted.length - 1] : null);
}

export function calculateSocso(wageSen: Sen, person: StatutoryPerson, p: SocsoParams): ContributionResult {
  const cat = p.categories.find((c) => matches(c, person));
  if (!cat || wageSen <= 0) return { employeeSen: 0, employerSen: 0, wageSen, basisSen: 0, category: cat?.key ?? null, note: cat ? undefined : "Not covered by SOCSO" };
  const row = lookupTable(p.table?.[cat.key], wageSen);
  if (row) return { employeeSen: row.employeeSen, employerSen: row.employerSen, wageSen, basisSen: row.toSen, category: cat.key, note: "Official table" };
  const [lo, hi] = wageBand(wageSen, p.lowBandUpperLimitsSen, p.bandWidthSen, p.wageCeilingSen);
  const mid = (lo + hi) / 2;
  return {
    employeeSen: roundToStep(applyBps(mid, cat.employeeRateBps), p.roundingStepSen),
    employerSen: roundToStep(applyBps(mid, cat.employerRateBps), p.roundingStepSen),
    wageSen,
    basisSen: Math.round(mid),
    category: cat.key,
  };
}

export function calculateEis(wageSen: Sen, person: StatutoryPerson, p: EisParams, opts: { exempt?: boolean } = {}): ContributionResult {
  const eligible = !opts.exempt && p.eligibleCitizenship.includes(person.citizenship) && person.age >= p.minAge && person.age <= p.maxAge;
  if (!eligible || wageSen <= 0) return { employeeSen: 0, employerSen: 0, wageSen, basisSen: 0, category: null, note: eligible ? undefined : "Not covered by EIS" };
  const row = lookupTable(p.table, wageSen);
  if (row) return { employeeSen: row.employeeSen, employerSen: row.employerSen, wageSen, basisSen: row.toSen, category: "EIS", note: "Official table" };
  const [lo, hi] = wageBand(wageSen, p.lowBandUpperLimitsSen, p.bandWidthSen, p.wageCeilingSen);
  const mid = (lo + hi) / 2;
  return {
    employeeSen: roundToStep(applyBps(mid, p.employeeRateBps), p.roundingStepSen),
    employerSen: roundToStep(applyBps(mid, p.employerRateBps), p.roundingStepSen),
    wageSen,
    basisSen: Math.round(mid),
    category: "EIS",
  };
}

// ─────────────────────────── PCB / MTD ───────────────────────────

export type TaxCategory = 1 | 2 | 3;

export type PcbProfile = {
  resident: boolean;
  /** 1 = single; 2 = married, spouse not working; 3 = married & spouse working / divorced / widowed */
  category: TaxCategory;
  /** Total child relief amount (e.g. 2 children × RM2,000) */
  childReliefSen: Sen;
  disabledSelf: boolean;
  disabledSpouse: boolean;
};

export type PcbInput = {
  month: number; // 1..12
  /** Σ(Y): accumulated normal taxable remuneration of previous months in the year (incl. prior employer) */
  ytdNormalSen: Sen;
  /** Σ(Yt) of previous months: accumulated additional remuneration already taxed */
  ytdAdditionalSen: Sen;
  /** Σ(K): accumulated employee EPF of previous months */
  ytdEpfSen: Sen;
  /** X: accumulated MTD paid in previous months */
  ytdPcbSen: Sen;
  /** Z: accumulated zakat paid in previous months */
  ytdZakatSen: Sen;
  /** Y1 / K1: current month normal remuneration and the EPF on it */
  currentNormalSen: Sen;
  currentNormalEpfSen: Sen;
  /** Yt / Kt: current month additional remuneration (bonus, arrears…) and EPF on it */
  currentAdditionalSen: Sen;
  currentAdditionalEpfSen: Sen;
  /** Zakat paid in the current month */
  currentZakatSen: Sen;
};

export type PcbResult = {
  totalSen: Sen;
  normalSen: Sen;
  additionalSen: Sen;
  zakatOffsetSen: Sen;
  category: TaxCategory;
  chargeableIncomeSen: number;
  annualTaxSen: number;
  detail: Record<string, number | string | boolean>;
};

export function taxCategoryFor(marital: "SINGLE" | "MARRIED" | "DIVORCED" | "WIDOWED", spouseWorking: boolean): TaxCategory {
  if (marital === "SINGLE") return 1;
  if (marital === "MARRIED" && !spouseWorking) return 2;
  return 3;
}

/** Gross annual tax on chargeable income per the progressive schedule (before rebates). */
export function grossTax(chargeableSen: number, p: PcbParams): number {
  if (chargeableSen <= 0) return 0;
  const brackets = [...p.brackets].sort((a, b) => a.fromSen - b.fromSen);
  let tax = 0;
  for (let i = 0; i < brackets.length; i++) {
    const from = brackets[i].fromSen;
    const to = brackets[i + 1]?.fromSen ?? Number.POSITIVE_INFINITY;
    if (chargeableSen <= from) break;
    tax += applyBps(Math.min(chargeableSen, to) - from, brackets[i].rateBps);
  }
  return tax;
}

/** (P − M) × R + B, where B already reflects the category's rebate when P ≤ rebate threshold. */
export function annualTaxAfterRebate(chargeableSen: number, category: TaxCategory, p: PcbParams): number {
  let tax = grossTax(chargeableSen, p);
  if (chargeableSen <= p.rebate.thresholdSen) {
    tax -= p.rebate.individualSen;
    if (category === 2) tax -= p.rebate.spouseSen;
  }
  return tax;
}

export function calculatePcb(input: PcbInput, profile: PcbProfile, p: PcbParams): PcbResult {
  const step = p.roundingStepSen;
  if (!profile.resident) {
    const total = ceilToStep(applyBps(input.currentNormalSen + input.currentAdditionalSen, p.nonResidentRateBps), step);
    return { totalSen: total, normalSen: total, additionalSen: 0, zakatOffsetSen: 0, category: profile.category, chargeableIncomeSen: 0, annualTaxSen: 0, detail: { method: "NON_RESIDENT_FLAT" } };
  }

  const n = 12 - input.month;
  const cap = p.reliefs.epfCapSen;
  const kPrev = Math.min(input.ytdEpfSen, cap);
  const k1 = Math.min(input.currentNormalEpfSen, cap - kPrev);
  const kt = Math.min(input.currentAdditionalEpfSen, cap - kPrev - k1);

  const reliefs =
    p.reliefs.individualSen +
    (profile.category === 2 ? p.reliefs.spouseSen : 0) +
    (profile.disabledSelf ? p.reliefs.disabledIndividualSen : 0) +
    (profile.category === 2 && profile.disabledSpouse ? p.reliefs.disabledSpouseSen : 0) +
    (profile.category === 1 ? 0 : profile.childReliefSen);

  const priorNet = input.ytdNormalSen + input.ytdAdditionalSen - kPrev;
  const y1 = input.currentNormalSen;

  // ── Normal remuneration (Yt = Kt = 0)
  const k2Normal = n > 0 ? Math.min(k1, Math.max(0, cap - kPrev - k1) / n) : 0;
  const pNormal = priorNet + (y1 - k1) + (y1 - k2Normal) * n - reliefs;
  const taxNormal = annualTaxAfterRebate(pNormal, profile.category, p);
  const mtdNormalRaw = (taxNormal - (input.ytdZakatSen + input.ytdPcbSen)) / (n + 1);
  const mtdNormal = mtdNormalRaw > 0 ? ceilToStep(mtdNormalRaw, step) : 0;

  // ── Additional remuneration
  let mtdAdditional = 0;
  let pAdd = pNormal;
  let taxAdd = taxNormal;
  if (input.currentAdditionalSen > 0) {
    const k2Add = n > 0 ? Math.min(k1, Math.max(0, cap - kPrev - k1 - kt) / n) : 0;
    pAdd = priorNet + (y1 - k1) + (y1 - k2Add) * n + (input.currentAdditionalSen - kt) - reliefs;
    taxAdd = annualTaxAfterRebate(pAdd, profile.category, p);
    const raw = taxAdd - (input.ytdPcbSen + input.ytdZakatSen + mtdNormal * (n + 1));
    mtdAdditional = raw > 0 ? ceilToStep(raw, step) : 0;
  }

  // ── Zakat paid this month offsets MTD
  let total = mtdNormal + mtdAdditional;
  const zakatOffset = Math.min(total, input.currentZakatSen);
  total -= zakatOffset;
  if (total < p.minimumDeductionSen) total = 0;

  return {
    totalSen: total,
    normalSen: mtdNormal,
    additionalSen: mtdAdditional,
    zakatOffsetSen: zakatOffset,
    category: profile.category,
    chargeableIncomeSen: Math.round(input.currentAdditionalSen > 0 ? pAdd : pNormal),
    annualTaxSen: Math.round(input.currentAdditionalSen > 0 ? taxAdd : taxNormal),
    detail: {
      method: "LHDN_COMPUTERISED_MTD",
      n,
      K: kPrev,
      K1: k1,
      Kt: kt,
      K2: Math.round(k2Normal * 100) / 100,
      reliefs,
      Y: input.ytdNormalSen,
      Y1: y1,
      Yt: input.currentAdditionalSen,
      X: input.ytdPcbSen,
      Z: input.ytdZakatSen,
      P_normal: Math.round(pNormal),
      tax_normal: Math.round(taxNormal),
    },
  };
}
