import type { EisParams, EpfParams, PcbParams, SocsoParams } from "./statutory";

/**
 * Initial statutory rule versions shipped with the system.
 *
 * IMPORTANT: these parameters encode the published methodologies as understood at the time
 * of development. They are seeded with `isVerified = false`. Before running production
 * payroll, an authorised payroll officer must verify each version against the official
 * KWSP Third Schedule, PERKESO contribution tables (Act 4 / Act 800) and the LHDN
 * "Specification for Monthly Tax Deduction (MTD) Calculations Using Computerised Calculation
 * Method" for the relevant year, then mark the version verified (or publish a corrected one).
 */

const RM = (ringgit: number) => Math.round(ringgit * 100);

// SOCSO/EIS share the same irregular low bands before RM100 steps.
const LOW_BANDS = [RM(30), RM(50), RM(70), RM(100), RM(140), RM(200), RM(300)];

export const EPF_2025_10: EpfParams = {
  categories: [
    {
      key: "MY_BELOW_60",
      label: "Malaysian / PR below 60",
      citizenship: ["CITIZEN", "PERMANENT_RESIDENT"],
      minAge: null,
      maxAge: 59,
      employeeRateBps: 1100,
      employerRateBps: 1300,
      employerRateAboveThresholdBps: 1200,
      thresholdSen: RM(5000),
    },
    {
      key: "MY_60_AND_ABOVE",
      label: "Malaysian aged 60 and above",
      citizenship: ["CITIZEN"],
      minAge: 60,
      maxAge: null,
      employeeRateBps: 0,
      employerRateBps: 400,
      employerRateAboveThresholdBps: 400,
      thresholdSen: RM(5000),
    },
    {
      key: "PR_60_AND_ABOVE",
      label: "Permanent resident aged 60 and above",
      citizenship: ["PERMANENT_RESIDENT"],
      minAge: 60,
      maxAge: null,
      employeeRateBps: 550,
      employerRateBps: 650,
      employerRateAboveThresholdBps: 600,
      thresholdSen: RM(5000),
    },
    {
      key: "NON_CITIZEN",
      label: "Non-Malaysian worker (mandatory from Oct 2025)",
      citizenship: ["NON_CITIZEN"],
      minAge: null,
      maxAge: 74,
      employeeRateBps: 200,
      employerRateBps: 200,
      employerRateAboveThresholdBps: 200,
      thresholdSen: RM(5000),
    },
  ],
  nilBelowSen: RM(10),
  bandWidthSen: RM(20),
  switchBandWidthAtSen: RM(5000),
  bandWidthAboveSen: RM(100),
  bandTableUpToSen: RM(20000),
};

export const SOCSO_2024_10: SocsoParams = {
  wageCeilingSen: RM(6000),
  lowBandUpperLimitsSen: LOW_BANDS,
  bandWidthSen: RM(100),
  roundingStepSen: 5,
  categories: [
    {
      key: "CAT1",
      label: "First category — Employment Injury + Invalidity (below 60)",
      citizenship: ["CITIZEN", "PERMANENT_RESIDENT"],
      minAge: null,
      maxAge: 59,
      employeeRateBps: 50,
      employerRateBps: 175,
    },
    {
      key: "CAT2",
      label: "Second category — Employment Injury only (60 and above)",
      citizenship: ["CITIZEN", "PERMANENT_RESIDENT"],
      minAge: 60,
      maxAge: null,
      employeeRateBps: 0,
      employerRateBps: 125,
    },
    {
      key: "FOREIGN",
      label: "Foreign worker — Employment Injury only",
      citizenship: ["NON_CITIZEN"],
      minAge: null,
      maxAge: null,
      employeeRateBps: 0,
      employerRateBps: 125,
    },
  ],
};

export const EIS_2024_10: EisParams = {
  wageCeilingSen: RM(6000),
  lowBandUpperLimitsSen: LOW_BANDS,
  bandWidthSen: RM(100),
  roundingStepSen: 5,
  employeeRateBps: 20,
  employerRateBps: 20,
  minAge: 18,
  maxAge: 59,
  eligibleCitizenship: ["CITIZEN", "PERMANENT_RESIDENT"],
};

export const PCB_YA2025: PcbParams = {
  brackets: [
    { fromSen: RM(0), rateBps: 0 },
    { fromSen: RM(5000), rateBps: 100 },
    { fromSen: RM(20000), rateBps: 300 },
    { fromSen: RM(35000), rateBps: 600 },
    { fromSen: RM(50000), rateBps: 1100 },
    { fromSen: RM(70000), rateBps: 1900 },
    { fromSen: RM(100000), rateBps: 2500 },
    { fromSen: RM(400000), rateBps: 2600 },
    { fromSen: RM(600000), rateBps: 2800 },
    { fromSen: RM(2000000), rateBps: 3000 },
  ],
  reliefs: {
    individualSen: RM(9000),
    spouseSen: RM(4000),
    childSen: RM(2000),
    disabledIndividualSen: RM(7000),
    disabledSpouseSen: RM(6000),
    epfCapSen: RM(4000),
  },
  rebate: { thresholdSen: RM(35000), individualSen: RM(400), spouseSen: RM(400) },
  nonResidentRateBps: 3000,
  minimumDeductionSen: RM(10),
  roundingStepSen: 5,
};

export const DEFAULT_RULES = [
  {
    code: "EPF" as const,
    name: "Employees Provident Fund (KWSP)",
    authority: "Kumpulan Wang Simpanan Pekerja",
    description: "Third Schedule contribution rates — employee and employer shares.",
    version: "EPF-2025.10",
    effectiveFrom: "2025-10-01",
    parameters: EPF_2025_10,
    sourceReference: "EPF Act 1991, Third Schedule; contribution rate for non-Malaysian workers effective October 2025 wages",
  },
  {
    code: "SOCSO" as const,
    name: "Social Security Organisation (PERKESO)",
    authority: "Pertubuhan Keselamatan Sosial",
    description: "Employees' Social Security Act 1969 contribution — wage ceiling RM6,000.",
    version: "SOCSO-2024.10",
    effectiveFrom: "2024-10-01",
    parameters: SOCSO_2024_10,
    sourceReference: "Employees' Social Security Act 1969 (Act 4), contribution schedule; wage ceiling RM6,000 from October 2024",
  },
  {
    code: "EIS" as const,
    name: "Employment Insurance System (SIP)",
    authority: "Pertubuhan Keselamatan Sosial",
    description: "Employment Insurance System Act 2017 — 0.2% employee + 0.2% employer, ceiling RM6,000.",
    version: "EIS-2024.10",
    effectiveFrom: "2024-10-01",
    parameters: EIS_2024_10,
    sourceReference: "Employment Insurance System Act 2017 (Act 800), Second Schedule; wage ceiling RM6,000 from October 2024",
  },
  {
    code: "PCB" as const,
    name: "Monthly Tax Deduction (PCB / MTD)",
    authority: "Lembaga Hasil Dalam Negeri",
    description: "Computerised calculation method for MTD, resident individual rates YA2023 onwards.",
    version: "PCB-YA2025",
    effectiveFrom: "2025-01-01",
    parameters: PCB_YA2025,
    sourceReference: "Income Tax (Deduction from Remuneration) Rules 1994; LHDN MTD computerised calculation specification",
  },
];
