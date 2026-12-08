import { describe, expect, it } from "vitest";
import { EIS_2024_10, EPF_2025_10, PCB_YA2025, SOCSO_2024_10 } from "@/server/payroll/defaults";
import {
  annualTaxAfterRebate,
  calculateEis,
  calculateEpf,
  calculatePcb,
  calculateSocso,
  epfBandUpperLimit,
  grossTax,
  taxCategoryFor,
  wageBand,
  type PcbInput,
} from "@/server/payroll/statutory";

const RM = (n: number) => Math.round(n * 100);
const citizen = (age = 30) => ({ age, citizenship: "CITIZEN" as const });

describe("EPF (Third Schedule band method)", () => {
  it("uses the upper limit of the RM20 band and rounds up to the ringgit", () => {
    // RM1,000.01–RM1,020.00 band → 11% × 1,020 = 112.20 → 113 ; 13% × 1,020 = 132.60 → 133
    expect(epfBandUpperLimit(RM(1000.01), EPF_2025_10)).toBe(RM(1020));
    const r = calculateEpf(RM(1010), citizen(), EPF_2025_10);
    expect(r.employeeSen).toBe(RM(113));
    expect(r.employerSen).toBe(RM(133));
  });

  it("RM3,000 → employee RM330, employer RM390", () => {
    const r = calculateEpf(RM(3000), citizen(), EPF_2025_10);
    expect([r.employeeSen, r.employerSen]).toEqual([RM(330), RM(390)]);
  });

  it("RM5,000 is still at the 13% employer rate", () => {
    const r = calculateEpf(RM(5000), citizen(), EPF_2025_10);
    expect([r.employeeSen, r.employerSen]).toEqual([RM(550), RM(650)]);
  });

  it("above RM5,000 switches to RM100 bands and 12% employer rate", () => {
    // RM5,000.01–RM5,100 → 11% × 5,100 = 561 ; 12% × 5,100 = 612
    const r = calculateEpf(RM(5000.5), citizen(), EPF_2025_10);
    expect(epfBandUpperLimit(RM(5000.5), EPF_2025_10)).toBe(RM(5100));
    expect([r.employeeSen, r.employerSen]).toEqual([RM(561), RM(612)]);
  });

  it("above RM20,000 applies the rate to the exact wage, rounded up", () => {
    const r = calculateEpf(RM(25000.4), citizen(), EPF_2025_10);
    expect(r.employeeSen).toBe(RM(2751)); // 2,750.044 → 2,751
    expect(r.employerSen).toBe(RM(3001)); // 3,000.048 → 3,001
  });

  it("no contribution for wages up to RM10", () => {
    expect(calculateEpf(RM(10), citizen(), EPF_2025_10).employeeSen).toBe(0);
  });

  it("citizens aged 60+: employee 0%, employer 4%", () => {
    const r = calculateEpf(RM(4000), citizen(61), EPF_2025_10);
    expect([r.employeeSen, r.employerSen]).toEqual([0, RM(160)]);
  });

  it("non-citizen workers: 2% / 2%", () => {
    const r = calculateEpf(RM(2000), { age: 30, citizenship: "NON_CITIZEN" }, EPF_2025_10);
    expect([r.employeeSen, r.employerSen]).toEqual([RM(40), RM(40)]);
  });

  it("honours a voluntary higher employee rate", () => {
    const r = calculateEpf(RM(3000), citizen(), EPF_2025_10, { employeeRateBpsOverride: 1300 });
    expect(r.employeeSen).toBe(RM(390));
  });
});

describe("SOCSO & EIS (wage band mid-point method)", () => {
  it("finds the band containing a wage", () => {
    expect(wageBand(RM(2950), SOCSO_2024_10.lowBandUpperLimitsSen, RM(100), RM(6000))).toEqual([RM(2900), RM(3000)]);
    expect(wageBand(RM(25), SOCSO_2024_10.lowBandUpperLimitsSen, RM(100), RM(6000))).toEqual([0, RM(30)]);
    expect(wageBand(RM(9000), SOCSO_2024_10.lowBandUpperLimitsSen, RM(100), RM(6000))).toEqual([RM(5900), RM(6000)]);
  });

  it("SOCSO category 1 at RM3,000: employer 51.65, employee 14.75", () => {
    const r = calculateSocso(RM(3000), citizen(), SOCSO_2024_10);
    expect([r.employerSen, r.employeeSen]).toEqual([RM(51.65), RM(14.75)]);
  });

  it("SOCSO is capped at the RM6,000 wage ceiling (employee max 29.75)", () => {
    const r = calculateSocso(RM(15000), citizen(), SOCSO_2024_10);
    expect(r.employeeSen).toBe(RM(29.75));
    expect(r.employerSen).toBe(RM(104.15));
  });

  it("SOCSO category 2 (60+) is employer-only", () => {
    const r = calculateSocso(RM(3000), citizen(62), SOCSO_2024_10);
    expect(r.employeeSen).toBe(0);
    expect(r.employerSen).toBe(RM(36.9)); // 1.25% × 2,950 = 36.875 → 36.90
  });

  it("an official band table overrides the formula", () => {
    const params = { ...SOCSO_2024_10, table: { CAT1: [{ fromSen: RM(2900.01), toSen: RM(3000), employeeSen: RM(14.75), employerSen: RM(51.65) }] } };
    const r = calculateSocso(RM(2999), citizen(), params);
    expect(r.note).toBe("Official table");
    expect(r.employerSen).toBe(RM(51.65));
  });

  it("EIS at RM3,000: 5.90 each; max 11.90 at the ceiling", () => {
    const a = calculateEis(RM(3000), citizen(), EIS_2024_10);
    expect([a.employeeSen, a.employerSen]).toEqual([RM(5.9), RM(5.9)]);
    const b = calculateEis(RM(20000), citizen(), EIS_2024_10);
    expect(b.employeeSen).toBe(RM(11.9));
  });

  it("EIS excludes employees aged 60+, foreign workers and exempt staff", () => {
    expect(calculateEis(RM(3000), citizen(60), EIS_2024_10).employeeSen).toBe(0);
    expect(calculateEis(RM(3000), { age: 30, citizenship: "NON_CITIZEN" }, EIS_2024_10).employeeSen).toBe(0);
    expect(calculateEis(RM(3000), citizen(), EIS_2024_10, { exempt: true }).employeeSen).toBe(0);
  });
});

describe("PCB / MTD (computerised calculation method)", () => {
  const base: PcbInput = {
    month: 1,
    ytdNormalSen: 0,
    ytdAdditionalSen: 0,
    ytdEpfSen: 0,
    ytdPcbSen: 0,
    ytdZakatSen: 0,
    currentNormalSen: 0,
    currentNormalEpfSen: 0,
    currentAdditionalSen: 0,
    currentAdditionalEpfSen: 0,
    currentZakatSen: 0,
  };
  const single = { resident: true, category: 1 as const, childReliefSen: 0, disabledSelf: false, disabledSpouse: false };

  it("progressive schedule: tax on RM50,000 is RM1,500 and on RM100,000 is RM9,400", () => {
    expect(grossTax(RM(50000), PCB_YA2025)).toBe(RM(1500));
    expect(grossTax(RM(100000), PCB_YA2025)).toBe(RM(9400));
    expect(grossTax(RM(5000), PCB_YA2025)).toBe(0);
  });

  it("applies the RM400 rebate (and spouse rebate for category 2) up to RM35,000", () => {
    expect(annualTaxAfterRebate(RM(30000), 1, PCB_YA2025)).toBe(RM(450 - 400));
    expect(annualTaxAfterRebate(RM(30000), 2, PCB_YA2025)).toBe(RM(450 - 800));
    expect(annualTaxAfterRebate(RM(40000), 1, PCB_YA2025)).toBe(RM(900));
  });

  it("derives the tax category from marital status", () => {
    expect(taxCategoryFor("SINGLE", false)).toBe(1);
    expect(taxCategoryFor("MARRIED", false)).toBe(2);
    expect(taxCategoryFor("MARRIED", true)).toBe(3);
    expect(taxCategoryFor("DIVORCED", false)).toBe(3);
  });

  it("RM5,000/month single, January → RM110.00", () => {
    // K1 = 550; K2 = min(550, (4000-550)/11) = 313.64; P = 4450 + (5000-313.64)×11 − 9000 = 47,000
    // Tax = (47,000 − 35,000) × 6% + 600 = 1,320 ; MTD = 1,320 / 12 = 110.00
    const r = calculatePcb({ ...base, currentNormalSen: RM(5000), currentNormalEpfSen: RM(550) }, single, PCB_YA2025);
    expect(r.chargeableIncomeSen).toBe(RM(47000));
    expect(r.totalSen).toBe(RM(110));
  });

  it("RM3,000/month single → no PCB (rebate exceeds tax)", () => {
    const r = calculatePcb({ ...base, currentNormalSen: RM(3000), currentNormalEpfSen: RM(330) }, single, PCB_YA2025);
    expect(r.totalSen).toBe(0);
  });

  it("RM10,000/month single, January → RM929.20 (rounded up to 5 sen)", () => {
    // P = 8,900 + (10,000 − 263.64)×11 − 9,000 = 107,000 ; tax = 7,000×25% + 9,400 = 11,150 ; /12 = 929.17 → 929.20
    const r = calculatePcb({ ...base, currentNormalSen: RM(10000), currentNormalEpfSen: RM(1100) }, single, PCB_YA2025);
    expect(r.totalSen).toBe(RM(929.2));
  });

  it("category 2 (non-working spouse) pays less than category 1", () => {
    const input = { ...base, currentNormalSen: RM(6000), currentNormalEpfSen: RM(660) };
    const c1 = calculatePcb(input, single, PCB_YA2025);
    const c2 = calculatePcb(input, { ...single, category: 2 }, PCB_YA2025);
    expect(c2.totalSen).toBeLessThan(c1.totalSen);
  });

  it("bonus month uses the additional-remuneration formula", () => {
    // RM5,000 salary + RM5,000 bonus in January. Normal MTD = 110.
    // Kt = 550; K2 = min(550, (4000−1100)/11) = 263.64; P = 4450 + 52,100 + 4,450 − 9,000 = 52,000
    // Tax = 2,000 × 11% + 1,500 = 1,720 ; additional MTD = 1,720 − 110 × 12 = 400 → total 510
    const r = calculatePcb(
      { ...base, currentNormalSen: RM(5000), currentNormalEpfSen: RM(550), currentAdditionalSen: RM(5000), currentAdditionalEpfSen: RM(550) },
      single,
      PCB_YA2025,
    );
    expect(r.normalSen).toBe(RM(110));
    expect(r.additionalSen).toBe(RM(400));
    expect(r.totalSen).toBe(RM(510));
  });

  it("uses year-to-date figures in later months", () => {
    // June, RM5,000 every month, PCB 110 paid Jan–May → still RM110
    const r = calculatePcb(
      { ...base, month: 6, ytdNormalSen: RM(25000), ytdEpfSen: RM(2750), ytdPcbSen: RM(550), currentNormalSen: RM(5000), currentNormalEpfSen: RM(550) },
      single,
      PCB_YA2025,
    );
    expect(r.totalSen).toBe(RM(110));
  });

  it("zakat paid this month offsets PCB", () => {
    const r = calculatePcb({ ...base, currentNormalSen: RM(5000), currentNormalEpfSen: RM(550), currentZakatSen: RM(50) }, single, PCB_YA2025);
    expect(r.zakatOffsetSen).toBe(RM(50));
    expect(r.totalSen).toBe(RM(60));
  });

  it("MTD below RM10 is not deducted", () => {
    // Choose a salary producing a tiny MTD
    const r = calculatePcb({ ...base, currentNormalSen: RM(3600), currentNormalEpfSen: RM(396) }, single, PCB_YA2025);
    expect(r.totalSen === 0 || r.totalSen >= RM(10)).toBe(true);
  });

  it("non-residents are taxed at a flat 30%", () => {
    const r = calculatePcb({ ...base, currentNormalSen: RM(4000) }, { ...single, resident: false }, PCB_YA2025);
    expect(r.totalSen).toBe(RM(1200));
  });
});
