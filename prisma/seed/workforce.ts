/**
 * TTraders Resources — demo workforce definition (DEVELOPMENT / DEMO ONLY).
 *
 * A deterministic, purely in-memory description of a Malaysian manufacturing company:
 * 15 departments, 185 active employees and a handful of historical (separated) records.
 * Nothing here touches the database; prisma/seed.ts turns it into records.
 *
 * Everything is fictional:
 *   • Names are assembled from common Malaysian name parts and do not refer to real people.
 *   • MyKad numbers use place-of-birth code "99" (never issued). Passports use the "XD" prefix.
 *   • Bank accounts start with "99", EPF/SOCSO references are "…-DEMO-…" placeholders.
 *   • Phone numbers use the unallocated "000" exchange; emails use the reserved ".example" TLD.
 *
 * Determinism: a private PRNG with a fixed seed drives every choice, so the same input date
 * always produces the same people. Only a few "recent hire" / "leaver" dates are expressed
 * relative to the seeding date so that the demo always contains probationers and recent exits.
 */
import { addDaysISO, type ISODate } from "../../src/lib/time";

export const DOMAIN = "ttraders.example";

export type Level = "EXEC" | "HEAD" | "SUP" | "LEAD" | "STAFF";
export type RoleKey = "SUPER_ADMIN" | "HR_ADMIN" | "HR_EXECUTIVE" | "MANAGER" | "EMPLOYEE";
export type EmpType = "PERMANENT" | "CONTRACT" | "TEMPORARY" | "PART_TIME" | "INTERN";
export type EmpStatus = "ACTIVE" | "PROBATION" | "ON_LEAVE" | "RESIGNED" | "TERMINATED";
export type ScheduleCode = "STD" | "OPS" | "PROD_DAY" | "PROD_ROT" | "WH_ROT";
export type Ethnicity = "MALAY" | "CHINESE" | "INDIAN" | "BORNEO" | "NEPAL" | "BANGLADESH" | "INDONESIA" | "MYANMAR" | "VIETNAM";

// ───────────────────────────── Organisation ─────────────────────────────

export const DEPARTMENTS = [
  { code: "PROD", name: "Production", target: 65, description: "Four production lines: machining, assembly and packaging across day, evening and night shifts" },
  { code: "QC", name: "Quality Control", target: 15, description: "Incoming, in-process and outgoing inspection, QA systems and laboratory testing" },
  { code: "WH", name: "Warehouse & Inventory", target: 18, description: "Raw material and finished goods stores, inventory control and material handling" },
  { code: "MAINT", name: "Maintenance", target: 12, description: "Preventive and breakdown maintenance of machines, utilities and facilities" },
  { code: "ENG", name: "Engineering", target: 10, description: "Process, production and industrial engineering; line balancing and continuous improvement" },
  { code: "HR", name: "Human Resources", target: 8, description: "People operations, payroll, recruitment, training and employee relations" },
  { code: "FIN", name: "Finance & Accounting", target: 7, description: "Accounting, costing, accounts payable/receivable and reporting" },
  { code: "PROC", name: "Procurement & Purchasing", target: 7, description: "Supplier sourcing, purchasing and vendor management" },
  { code: "LOG", name: "Logistics & Distribution", target: 12, description: "Outbound delivery, fleet and distribution planning" },
  { code: "SALES", name: "Sales & Marketing", target: 8, description: "OEM and distributor accounts, marketing and customer service" },
  { code: "ADMIN", name: "Administration", target: 6, description: "Office administration, reception, facilities and company vehicles" },
  { code: "HSE", name: "Health, Safety & Environment", target: 5, description: "Occupational safety and health (OSHA 1994), environmental compliance and emergency response" },
  { code: "RND", name: "Research & Development", target: 5, description: "New product development, prototyping and materials testing" },
  { code: "IT", name: "IT & Technical Support", target: 4, description: "Systems, network, shop-floor terminals and user support" },
  { code: "MGMT", name: "Management", target: 3, description: "General management, operations and factory leadership" },
] as const;
export type DeptCode = (typeof DEPARTMENTS)[number]["code"];

export type PositionDef = { code: string; title: string; dept: DeptCode; grade: string; level: Level; count: number; pay: [number, number] };

/** Active headcount per position. Counts per department add up to the department targets above. */
export const POSITIONS: PositionDef[] = [
  // Production (65)
  { code: "PRD-MGR", title: "Production Manager", dept: "PROD", grade: "M2", level: "HEAD", count: 1, pay: [10000, 11500] },
  { code: "PRD-SUP", title: "Production Supervisor", dept: "PROD", grade: "S2", level: "SUP", count: 4, pay: [3900, 4800] },
  { code: "PRD-LL", title: "Line Leader", dept: "PROD", grade: "S1", level: "LEAD", count: 8, pay: [2800, 3400] },
  { code: "PRD-MOP", title: "Machine Operator", dept: "PROD", grade: "O2", level: "STAFF", count: 30, pay: [1800, 2450] },
  { code: "PRD-AOP", title: "Assembly Operator", dept: "PROD", grade: "O1", level: "STAFF", count: 12, pay: [1750, 2200] },
  { code: "PRD-TEC", title: "Production Technician", dept: "PROD", grade: "T2", level: "STAFF", count: 6, pay: [2600, 3500] },
  { code: "PRD-POP", title: "Packaging Operator", dept: "PROD", grade: "O1", level: "STAFF", count: 4, pay: [1700, 2000] },
  // Quality Control (15)
  { code: "QC-MGR", title: "QC Manager", dept: "QC", grade: "M2", level: "HEAD", count: 1, pay: [8500, 9500] },
  { code: "QC-SUP", title: "QC Supervisor", dept: "QC", grade: "S2", level: "SUP", count: 2, pay: [3800, 4500] },
  { code: "QC-QAE", title: "QA Executive", dept: "QC", grade: "E2", level: "STAFF", count: 2, pay: [3500, 4500] },
  { code: "QC-QI", title: "Quality Inspector", dept: "QC", grade: "O2", level: "STAFF", count: 8, pay: [2000, 2600] },
  { code: "QC-LAB", title: "Laboratory Technician", dept: "QC", grade: "T1", level: "STAFF", count: 2, pay: [2400, 3000] },
  // Warehouse & Inventory (18)
  { code: "WH-MGR", title: "Warehouse Manager", dept: "WH", grade: "M2", level: "HEAD", count: 1, pay: [7500, 8500] },
  { code: "WH-SUP", title: "Warehouse Supervisor", dept: "WH", grade: "S2", level: "SUP", count: 2, pay: [3600, 4300] },
  { code: "WH-INV", title: "Inventory Executive", dept: "WH", grade: "E1", level: "STAFF", count: 2, pay: [3000, 3800] },
  { code: "WH-STK", title: "Storekeeper", dept: "WH", grade: "O2", level: "STAFF", count: 5, pay: [2000, 2500] },
  { code: "WH-FORK", title: "Forklift Operator", dept: "WH", grade: "O2", level: "STAFF", count: 8, pay: [2000, 2500] },
  // Maintenance (12)
  { code: "MNT-MGR", title: "Maintenance Manager", dept: "MAINT", grade: "M2", level: "HEAD", count: 1, pay: [8000, 9000] },
  { code: "MNT-SUP", title: "Maintenance Supervisor", dept: "MAINT", grade: "S2", level: "SUP", count: 1, pay: [4200, 5000] },
  { code: "MNT-MECH", title: "Mechanical Technician", dept: "MAINT", grade: "T2", level: "STAFF", count: 6, pay: [2600, 3600] },
  { code: "MNT-ELEC", title: "Electrical Technician", dept: "MAINT", grade: "T2", level: "STAFF", count: 4, pay: [2800, 3800] },
  // Engineering (10)
  { code: "ENG-MGR", title: "Engineering Manager", dept: "ENG", grade: "M2", level: "HEAD", count: 1, pay: [10000, 11000] },
  { code: "ENG-PE", title: "Process Engineer", dept: "ENG", grade: "E3", level: "STAFF", count: 3, pay: [4500, 6500] },
  { code: "ENG-PDE", title: "Production Engineer", dept: "ENG", grade: "E3", level: "STAFF", count: 3, pay: [4300, 6200] },
  { code: "ENG-IE", title: "Industrial Engineer", dept: "ENG", grade: "E3", level: "STAFF", count: 3, pay: [4200, 6000] },
  // Human Resources (8)
  { code: "HR-MGR", title: "HR Manager", dept: "HR", grade: "M2", level: "HEAD", count: 1, pay: [9000, 9500] },
  { code: "HR-EXE", title: "HR Executive", dept: "HR", grade: "E2", level: "STAFF", count: 3, pay: [3500, 4800] },
  { code: "HR-PAY", title: "Payroll Executive", dept: "HR", grade: "E2", level: "STAFF", count: 1, pay: [3800, 4800] },
  { code: "HR-AST", title: "HR Assistant", dept: "HR", grade: "N2", level: "STAFF", count: 3, pay: [2000, 2500] },
  // Finance & Accounting (7)
  { code: "FIN-MGR", title: "Finance Manager", dept: "FIN", grade: "M2", level: "HEAD", count: 1, pay: [11000, 11500] },
  { code: "FIN-ACC", title: "Accountant", dept: "FIN", grade: "E3", level: "STAFF", count: 2, pay: [4800, 6000] },
  { code: "FIN-AEX", title: "Accounts Executive", dept: "FIN", grade: "E1", level: "STAFF", count: 2, pay: [3200, 4000] },
  { code: "FIN-AST", title: "Finance Assistant", dept: "FIN", grade: "N2", level: "STAFF", count: 2, pay: [2200, 2800] },
  // Procurement & Purchasing (7)
  { code: "PRC-MGR", title: "Procurement Manager", dept: "PROC", grade: "M2", level: "HEAD", count: 1, pay: [8000, 9000] },
  { code: "PRC-PUR", title: "Purchasing Executive", dept: "PROC", grade: "E1", level: "STAFF", count: 4, pay: [3200, 4200] },
  { code: "PRC-AST", title: "Procurement Assistant", dept: "PROC", grade: "N2", level: "STAFF", count: 2, pay: [2100, 2600] },
  // Logistics & Distribution (12)
  { code: "LOG-MGR", title: "Logistics Manager", dept: "LOG", grade: "M2", level: "HEAD", count: 1, pay: [7500, 8500] },
  { code: "LOG-EXE", title: "Logistics Executive", dept: "LOG", grade: "E1", level: "STAFF", count: 2, pay: [3200, 4000] },
  { code: "LOG-DC", title: "Delivery Coordinator", dept: "LOG", grade: "N2", level: "STAFF", count: 2, pay: [2600, 3200] },
  { code: "LOG-DRV", title: "Driver", dept: "LOG", grade: "O2", level: "STAFF", count: 7, pay: [2000, 2600] },
  // Sales & Marketing (8)
  { code: "SLS-MGR", title: "Sales Manager", dept: "SALES", grade: "M2", level: "HEAD", count: 1, pay: [9500, 10500] },
  { code: "SLS-EXE", title: "Sales Executive", dept: "SALES", grade: "E2", level: "STAFF", count: 5, pay: [3300, 4200] },
  { code: "SLS-MKT", title: "Marketing Executive", dept: "SALES", grade: "E2", level: "STAFF", count: 2, pay: [3500, 4500] },
  // Administration (6)
  { code: "ADM-MGR", title: "Administration Manager", dept: "ADMIN", grade: "M2", level: "HEAD", count: 1, pay: [6500, 7500] },
  { code: "ADM-EXE", title: "Administrative Executive", dept: "ADMIN", grade: "E1", level: "STAFF", count: 2, pay: [2800, 3500] },
  { code: "ADM-AST", title: "Administrative Assistant", dept: "ADMIN", grade: "N1", level: "STAFF", count: 3, pay: [1900, 2400] },
  // Health, Safety & Environment (5)
  { code: "HSE-MGR", title: "HSE Manager", dept: "HSE", grade: "M2", level: "HEAD", count: 1, pay: [8000, 9000] },
  { code: "HSE-SO", title: "Safety Officer", dept: "HSE", grade: "E2", level: "STAFF", count: 2, pay: [3800, 5000] },
  { code: "HSE-SA", title: "Safety Assistant", dept: "HSE", grade: "N2", level: "STAFF", count: 2, pay: [2200, 2800] },
  // Research & Development (5)
  { code: "RND-MGR", title: "R&D Manager", dept: "RND", grade: "M2", level: "HEAD", count: 1, pay: [9500, 10500] },
  { code: "RND-RE", title: "Research Executive", dept: "RND", grade: "E3", level: "STAFF", count: 2, pay: [4000, 5500] },
  { code: "RND-PDT", title: "Product Development Technician", dept: "RND", grade: "T2", level: "STAFF", count: 2, pay: [2800, 3500] },
  // IT & Technical Support (4)
  { code: "IT-MGR", title: "IT Manager", dept: "IT", grade: "M2", level: "HEAD", count: 1, pay: [11000, 12000] },
  { code: "IT-SYS", title: "System Administrator", dept: "IT", grade: "E3", level: "STAFF", count: 1, pay: [5000, 6500] },
  { code: "IT-SUP", title: "IT Support Technician", dept: "IT", grade: "T1", level: "STAFF", count: 2, pay: [2800, 3600] },
  // Management (3)
  { code: "MG-GM", title: "General Manager", dept: "MGMT", grade: "X1", level: "EXEC", count: 1, pay: [25000, 25000] },
  { code: "MG-OPM", title: "Operations Manager", dept: "MGMT", grade: "X2", level: "EXEC", count: 1, pay: [15000, 16000] },
  { code: "MG-FM", title: "Factory Manager", dept: "MGMT", grade: "X2", level: "EXEC", count: 1, pay: [15500, 16500] },
];

/** Who each department head reports to (General Manager / Operations Manager / Factory Manager). */
const HEAD_REPORTS_TO: Record<DeptCode, string> = {
  PROD: "MG-FM#0", QC: "MG-FM#0", MAINT: "MG-FM#0", ENG: "MG-FM#0", HSE: "MG-FM#0",
  WH: "MG-OPM#0", LOG: "MG-OPM#0", PROC: "MG-OPM#0",
  HR: "MG-GM#0", FIN: "MG-GM#0", SALES: "MG-GM#0", ADMIN: "MG-GM#0", IT: "MG-GM#0", RND: "MG-GM#0",
  MGMT: "MG-GM#0",
};

/** Default work schedule per department (office vs factory-floor hours). */
const DEPT_SCHEDULE: Record<DeptCode, ScheduleCode> = {
  PROD: "PROD_DAY", QC: "OPS", WH: "OPS", MAINT: "OPS", ENG: "OPS", HSE: "OPS", LOG: "OPS",
  HR: "STD", FIN: "STD", PROC: "STD", SALES: "STD", ADMIN: "STD", RND: "STD", IT: "STD", MGMT: "STD",
};

// ───────────────────────────── Shift rotation (configurable) ─────────────────────────────

/**
 * Rotating schedules. The weekly pattern of the work schedule gives working vs rest days; the
 * rotation decides which shift applies in a given week. Change `cycle`, `rotateEveryDays` or
 * `anchor` here and reseed to alter the rotation; individual days can also be overridden in the
 * app (Attendance → shift assignment), because rotation is materialised as ShiftAssignment rows.
 */
export const ROTATIONS: Record<"PROD_ROT" | "WH_ROT", { cycle: string[]; rotateEveryDays: number; anchor: ISODate; workDays: number[] }> = {
  PROD_ROT: { cycle: ["DAY", "EVENING", "NIGHT"], rotateEveryDays: 7, anchor: "2026-01-05", workDays: [1, 2, 3, 4, 5] },
  WH_ROT: { cycle: ["DAY", "EVENING"], rotateEveryDays: 7, anchor: "2026-01-05", workDays: [1, 2, 3, 4, 5] },
};

export function rotationShiftCode(schedule: "PROD_ROT" | "WH_ROT", offset: number, date: ISODate): string {
  const r = ROTATIONS[schedule];
  const days = Math.floor((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${r.anchor}T00:00:00Z`)) / 86_400_000);
  const period = Math.floor(days / r.rotateEveryDays);
  const idx = (((period + offset) % r.cycle.length) + r.cycle.length) % r.cycle.length;
  return r.cycle[idx];
}

// ───────────────────────────── People ─────────────────────────────

export type Person = {
  key: string; // stable slot key, e.g. "PRD-MOP#0"
  persona?: string; // legacy demo persona key
  first: string;
  last: string;
  gender: "MALE" | "FEMALE";
  ethnicity: Ethnicity;
  dob: ISODate;
  citizenship: "CITIZEN" | "PERMANENT_RESIDENT" | "NON_CITIZEN";
  nationality: string;
  marital: "SINGLE" | "MARRIED" | "DIVORCED" | "WIDOWED";
  spouseWorking: boolean;
  children: number;
  zakat: number;
  dept: DeptCode;
  pos: string; // position code
  level: Level;
  managerKey: string | null;
  team: string | null; // e.g. "Line 2 · Team 2B"
  schedule: ScheduleCode;
  rotationOffset: number | null;
  type: EmpType;
  status: EmpStatus;
  join: ISODate;
  probationEnd: ISODate;
  confirmed: ISODate | null;
  contractEnd: ISODate | null;
  exit: { date: ISODate; type: "RESIGNATION" | "TERMINATION" | "CONTRACT_END"; reason: string } | null;
  basic: number;
  allowances: [string, number][];
  otEligible: boolean;
  email: string;
  role: RoleKey;
  icNumber: string | null;
  passportNo: string | null;
  epfNumber: string | null;
  socsoNumber: string;
  taxNumber: string;
  phone: string;
  personalEmail: string;
  address: { line1: string; line2: string | null; city: string; state: string; postcode: string };
  bank: { name: string; accountNo: string };
  emergency: { name: string; relationship: string; phone: string };
  isHistorical: boolean;
};

type Persona = Partial<Omit<Person, "key" | "address" | "bank" | "emergency">> & { persona: string; slot: string; first: string; last: string; gender: "MALE" | "FEMALE"; ethnicity: Ethnicity };

/**
 * Legacy demo personas from earlier releases, kept so that documentation, screenshots and
 * tests stay familiar. They are placed into specific organisational slots.
 */
const PERSONAS: Persona[] = [
  { persona: "gm", slot: "MG-GM#0", first: "Ahmad Faizal", last: "Rahman", gender: "MALE", ethnicity: "MALAY", dob: "1972-04-18", join: "2012-03-01", basic: 25000, marital: "MARRIED", spouseWorking: false, children: 3, zakat: 150 },
  { persona: "opm", slot: "MG-OPM#0", first: "Kavitha", last: "Muniandy", gender: "FEMALE", ethnicity: "INDIAN", dob: "1983-03-27", join: "2014-06-02", basic: 15000, marital: "MARRIED", spouseWorking: true, children: 2 },
  { persona: "hrm", slot: "HR-MGR#0", first: "Nurul Aisyah", last: "Hassan", gender: "FEMALE", ethnicity: "MALAY", dob: "1985-09-02", join: "2016-07-11", basic: 9500, marital: "MARRIED", spouseWorking: true, children: 2, email: `hr.admin@${DOMAIN}`, role: "HR_ADMIN" },
  { persona: "hre", slot: "HR-EXE#0", first: "Mei Ling", last: "Tan", gender: "FEMALE", ethnicity: "CHINESE", dob: "1993-01-25", join: "2020-02-03", basic: 4800, email: `hr.exec@${DOMAIN}`, role: "HR_EXECUTIVE" },
  { persona: "hra", slot: "HR-AST#0", first: "Aina", last: "Sofea", gender: "FEMALE", ethnicity: "MALAY", dob: "2003-08-08", join: "2026-07-01", basic: 1500, type: "INTERN", status: "PROBATION", contractEnd: "2026-12-31" },
  { persona: "itm", slot: "IT-MGR#0", first: "Hafiz", last: "Iskandar", gender: "MALE", ethnicity: "MALAY", dob: "1984-11-30", join: "2017-05-15", basic: 12000, marital: "MARRIED", spouseWorking: true, children: 1, email: `admin@${DOMAIN}`, role: "SUPER_ADMIN" },
  { persona: "sysadm", slot: "IT-SYS#0", first: "Kai Xiang", last: "Wong", gender: "MALE", ethnicity: "CHINESE", dob: "1994-10-02", join: "2020-08-17", basic: 6500 },
  { persona: "itsup", slot: "IT-SUP#0", first: "Muhammad", last: "Haziq", gender: "MALE", ethnicity: "MALAY", dob: "1998-07-28", join: "2023-02-01", basic: 3400 },
  { persona: "pe", slot: "ENG-PE#0", first: "Priya Devi", last: "Ramasamy", gender: "FEMALE", ethnicity: "INDIAN", dob: "1995-02-11", join: "2021-01-04", basic: 6200, marital: "MARRIED", spouseWorking: true },
  { persona: "prdm", slot: "PRD-MGR#0", first: "Daniel", last: "Lim Wei Jie", gender: "MALE", ethnicity: "CHINESE", dob: "1987-06-14", join: "2018-01-08", basic: 11000, marital: "MARRIED", spouseWorking: true, children: 2, email: `manager@${DOMAIN}`, role: "MANAGER" },
  { persona: "emp", slot: "PRD-MOP#0", first: "Siti Nur", last: "Amirah", gender: "FEMALE", ethnicity: "MALAY", dob: "1996-03-09", join: "2021-09-01", basic: 2300, email: `employee@${DOMAIN}`, role: "EMPLOYEE" },
  { persona: "peer", slot: "PRD-MOP#2", first: "Nur Izzati", last: "Roslan", gender: "FEMALE", ethnicity: "MALAY", dob: "1998-05-14", join: "2022-04-11", basic: 2150, email: `izzati.roslan@${DOMAIN}` },
  { persona: "fim", slot: "FIN-MGR#0", first: "Rajesh Kumar", last: "Subramaniam", gender: "MALE", ethnicity: "INDIAN", dob: "1982-12-05", join: "2015-10-19", basic: 11500, marital: "MARRIED", spouseWorking: false, children: 2 },
  { persona: "acc", slot: "FIN-ACC#0", first: "Kah Hoe", last: "Lee", gender: "MALE", ethnicity: "CHINESE", dob: "1990-08-21", join: "2019-04-01", basic: 5200, marital: "MARRIED", spouseWorking: true },
  { persona: "fae1", slot: "FIN-AEX#0", first: "Farah Nadia", last: "Ismail", gender: "FEMALE", ethnicity: "MALAY", dob: "1997-05-17", join: "2022-03-14", basic: 3600, zakat: 30 },
  { persona: "fae2", slot: "FIN-AEX#1", first: "Jia Hui", last: "Lim", gender: "FEMALE", ethnicity: "CHINESE", dob: "1998-01-30", join: "2025-04-01", basic: 3400, type: "CONTRACT", contractEnd: "2027-03-31" },
  { persona: "sle", slot: "SLS-EXE#0", first: "Arjun", last: "Nair", gender: "MALE", ethnicity: "INDIAN", dob: "1993-06-23", join: "2020-05-18", basic: 3600 },
  { persona: "sle2", slot: "SLS-EXE#1", first: "Siew Yen", last: "Chong", gender: "FEMALE", ethnicity: "CHINESE", dob: "2000-04-04", join: "2026-08-03", basic: 3500, status: "PROBATION", probationEnd: "2027-02-02" },
  { persona: "mkt", slot: "SLS-MKT#0", first: "Azlan Shah", last: "Omar", gender: "MALE", ethnicity: "MALAY", dob: "1992-11-12", join: "2019-11-11", basic: 4000, marital: "MARRIED", spouseWorking: false, children: 1 },
  { persona: "whsup", slot: "WH-SUP#0", first: "Mohd Rizal", last: "Yusof", gender: "MALE", ethnicity: "MALAY", dob: "1991-09-09", join: "2018-09-03", basic: 3900, marital: "MARRIED", spouseWorking: false, children: 2 },
  { persona: "inv", slot: "WH-INV#0", first: "Hui Min", last: "Ng", gender: "FEMALE", ethnicity: "CHINESE", dob: "1999-12-19", join: "2022-10-10", basic: 3300 },
  { persona: "stk", slot: "WH-STK#0", first: "Zulkifli", last: "Abdullah", gender: "MALE", ethnicity: "MALAY", dob: "1965-05-05", join: "2010-01-04", basic: 2500, marital: "WIDOWED", zakat: 40 },
  { persona: "fork", slot: "WH-FORK#0", first: "Van Minh", last: "Nguyen", gender: "MALE", ethnicity: "VIETNAM", dob: "1995-10-15", join: "2023-06-05", basic: 2100, citizenship: "NON_CITIZEN", nationality: "Vietnamese", type: "CONTRACT", contractEnd: "2027-06-04" },
  { persona: "qa", slot: "QC-QAE#0", first: "Syafiqah", last: "Kamal", gender: "FEMALE", ethnicity: "MALAY", dob: "1999-09-21", join: "2026-10-01", basic: 4500, status: "PROBATION" },
];

/** Separated employees — historical records, not part of the active workforce. */
type Leaver = { slot: string; persona?: Persona; exitDaysAgo: number | "M1_END"; type: "RESIGNATION" | "TERMINATION" | "CONTRACT_END"; reason: string; empType?: EmpType };
const LEAVERS: Leaver[] = [
  { slot: "SLS-EXE#x1", exitDaysAgo: "M1_END", type: "RESIGNATION", reason: "Pursuing further studies", persona: { persona: "leaver", slot: "SLS-EXE#x1", first: "Boon Keat", last: "Goh", gender: "MALE", ethnicity: "CHINESE", dob: "1994-02-14", join: "2021-03-01", basic: 3500 } },
  { slot: "PRD-LL#x1", exitDaysAgo: 300, type: "RESIGNATION", reason: "Career change — joined family business" },
  { slot: "PRD-MOP#x1", exitDaysAgo: 250, type: "RESIGNATION", reason: "Relocating to Johor Bahru" },
  { slot: "MNT-ELEC#x1", exitDaysAgo: 200, type: "RESIGNATION", reason: "Accepted an overseas position" },
  { slot: "PRD-MOP#x2", exitDaysAgo: 170, type: "TERMINATION", reason: "Dismissed after domestic inquiry — habitual absenteeism" },
  { slot: "LOG-DRV#x1", exitDaysAgo: 140, type: "RESIGNATION", reason: "Better remuneration elsewhere" },
  { slot: "PRD-AOP#x1", exitDaysAgo: 120, type: "RESIGNATION", reason: "Family commitments" },
  { slot: "PRD-POP#x1", exitDaysAgo: 75, type: "CONTRACT_END", reason: "Temporary contract for seasonal peak ended", empType: "TEMPORARY" },
  { slot: "WH-FORK#x1", exitDaysAgo: 60, type: "RESIGNATION", reason: "Moved to a logistics company closer to home" },
  { slot: "WH-STK#x1", exitDaysAgo: 40, type: "TERMINATION", reason: "Employment not confirmed at end of probation" },
  { slot: "QC-QI#x1", exitDaysAgo: 30, type: "RESIGNATION", reason: "Pursuing a diploma full-time" },
];

// Slot-level attribute choices (deterministic, by slot key).
const FOREIGN_SLOTS: Record<string, Ethnicity> = {
  "PRD-MOP#18": "NEPAL", "PRD-MOP#19": "NEPAL", "PRD-MOP#20": "BANGLADESH", "PRD-MOP#21": "INDONESIA", "PRD-MOP#22": "MYANMAR",
  "PRD-MOP#25": "NEPAL", "PRD-MOP#26": "BANGLADESH", "PRD-MOP#27": "NEPAL", "PRD-MOP#28": "INDONESIA", "PRD-MOP#29": "MYANMAR",
  "PRD-AOP#6": "INDONESIA", "PRD-AOP#7": "NEPAL",
};
const TEMPORARY_SLOTS = new Set(["PRD-POP#2", "PRD-POP#3", "PRD-AOP#9", "PRD-AOP#10", "PRD-AOP#11", "PRD-MOP#13", "PRD-MOP#14", "WH-STK#4", "ADM-AST#2"]);
const CONTRACT_SLOTS = new Set(["ENG-IE#2", "RND-RE#1", "LOG-DRV#5", "LOG-DRV#6", "HSE-SA#1", "IT-SUP#1"]);
/** Recent hires — still on probation; join dates relative to the seeding date. */
const RECENT_HIRES: Record<string, number> = {
  "PRD-MOP#7": 24, "PRD-MOP#15": 52, "PRD-TEC#5": 68, "PRD-AOP#11": 80, "QC-QI#7": 38, "WH-FORK#7": 17, "MNT-MECH#5": 61,
  "MNT-ELEC#3": 45, "PRC-PUR#3": 30, "LOG-DC#1": 73, "ADM-AST#2": 12, "HR-AST#2": 58, "RND-RE#1": 86,
};
/** Employees currently on extended leave (status ON_LEAVE). */
export const ON_LEAVE_SLOTS: Record<string, "MAT" | "HL"> = { "QC-QI#3": "MAT", "PRD-MOP#10": "HL" };

// ───────────────────────────── Name pools ─────────────────────────────

const NAMES: Record<Ethnicity, { male: string[]; female: string[]; last: string[]; maleLast?: string[]; nationality: string }> = {
  MALAY: {
    male: ["Muhammad Firdaus", "Ahmad Syafiq", "Mohd Hafizi", "Amirul Hakim", "Muhammad Aiman", "Nik Azrul", "Khairul Anuar", "Mohd Faizal", "Syahmi Iqbal", "Muhammad Haikal", "Danial Haris", "Ariff Hakimi", "Shahrul Nizam", "Zulhilmi", "Muhammad Afiq", "Izzat Hakim", "Najmi Hazim", "Mohd Rusydi", "Fikri Aiman", "Harith Iskandar", "Luqman Hakim", "Wan Zikri", "Asyraf Danial", "Mohd Hazwan", "Fahmi Rashid", "Taufiq Hidayat", "Safwan Irfan", "Imran Hakimi", "Mohd Rizuan", "Azri Shafiq", "Hakim Zulkifli", "Syazwan Amin", "Faris Aqil", "Hairul Azmi", "Mohd Nazri"],
    female: ["Nur Aisyah", "Siti Hajar", "Nurul Syahirah", "Nur Hidayah", "Najwa Aqilah", "Siti Balqis", "Nurul Liyana", "Nur Atiqah", "Fatin Nabilah", "Nur Hanis", "Sabrina Diyana", "Nur Syazwani", "Athirah Farhana", "Siti Nabilah", "Nur Hasanah", "Insyirah Amani", "Siti Zulaikha", "Nur Maisarah", "Nurul Afiqah", "Puteri Batrisyia", "Raihana Sofia", "Nor Azura", "Farah Hanim", "Nur Ain", "Siti Khadijah", "Nurul Huda", "Alya Natasha", "Nur Fatihah"],
    last: ["Abdullah", "Ismail", "Hassan", "Ibrahim", "Yusof", "Osman", "Razak", "Hamid", "Rahim", "Salleh", "Kassim", "Mahmud", "Zakaria", "Aziz", "Jamal", "Rosli", "Halim", "Karim", "Mansor", "Ramli", "Sulaiman", "Bakar", "Daud", "Musa", "Hashim", "Latif", "Kamarudin", "Zainal", "Nordin", "Shukor", "Ghazali", "Hamzah"],
    nationality: "Malaysian",
  },
  CHINESE: {
    male: ["Wei Jie", "Jun Hao", "Zhi Hao", "Kok Leong", "Chee Keong", "Boon Hock", "Yong Sheng", "Kah Wai", "Jia Le", "Wei Liang", "Kian Seng", "Hong Wei", "Zhen Yu", "Chun Kit", "Ming Han", "Ka Hoe"],
    female: ["Hui Ling", "Xin Yi", "Siew Ling", "Pei Shan", "Li Ying", "Jia Xuan", "Yee Ling", "Wen Qi", "Shu Fen", "Kar Mun", "Sook Yee", "Hui Wen", "Jing Yi", "Mei Xuan"],
    last: ["Tan", "Lim", "Lee", "Ng", "Wong", "Chong", "Ong", "Goh", "Chan", "Teh", "Yap", "Lau", "Ho", "Chua", "Koh", "Low", "Tay", "Foo", "Cheah", "Liew"],
    nationality: "Malaysian",
  },
  INDIAN: {
    male: ["Ganesh", "Suresh", "Ravi", "Vignesh", "Karthik", "Prakash", "Dinesh", "Thinesh", "Mugilan", "Sathish", "Kumaran", "Logesh", "Navin", "Saravanan"],
    female: ["Shalini", "Thivya", "Nisha", "Revathi", "Kalaivani", "Pavithra", "Malini", "Sangeetha", "Janani", "Yamini", "Deepa", "Vanitha"],
    last: ["Krishnan", "Rajendran", "Selvaraj", "Arumugam", "Govindasamy", "Raman", "Perumal", "Maniam", "Shanmugam", "Pillai", "Muthu", "Velu"],
    nationality: "Malaysian",
  },
  BORNEO: {
    male: ["Melvin", "Jerome", "Ivan", "Benedict", "Dominic"],
    female: ["Clarice", "Rachel", "Grace", "Vivian", "Agnes"],
    last: ["Gimbang", "Juin", "Sunggit", "Majalang", "Lajim", "Ambrose", "Sigar"],
    nationality: "Malaysian",
  },
  NEPAL: { male: ["Ram Bahadur", "Bishal", "Suman", "Dipak", "Prakash", "Bikash"], female: ["Sita", "Gita"], last: ["Thapa", "Gurung", "Rai", "Tamang", "Magar", "Shrestha"], nationality: "Nepalese" },
  BANGLADESH: { male: ["Md Rakib", "Abdul Karim", "Shahidul", "Md Sohel"], female: ["Rokeya"], last: ["Hossain", "Mia", "Islam", "Rahman"], nationality: "Bangladeshi" },
  INDONESIA: { male: ["Agus", "Budi", "Rudi", "Joko"], female: ["Dewi", "Sri Wahyuni", "Ratna"], last: ["Setiawan", "Santoso", "Hidayat", "Pratama", "Wibowo"], nationality: "Indonesian" },
  MYANMAR: { male: ["Kyaw Zin", "Aung Ko", "Min Thu"], female: ["Thandar"], last: ["Oo", "Win", "Naing", "Htun"], nationality: "Myanmar" },
  VIETNAM: { male: ["Van Minh"], female: ["Thi Lan"], last: ["Nguyen"], nationality: "Vietnamese" },
};

const CITIES = [
  { city: "Shah Alam", postcode: "40150" }, { city: "Klang", postcode: "41200" }, { city: "Kapar", postcode: "42200" }, { city: "Meru", postcode: "41050" },
  { city: "Puchong", postcode: "47100" }, { city: "Subang Jaya", postcode: "47500" }, { city: "Petaling Jaya", postcode: "46000" }, { city: "Setia Alam", postcode: "40170" },
  { city: "Bukit Raja", postcode: "41050" }, { city: "Port Klang", postcode: "42000" }, { city: "Banting", postcode: "42700" }, { city: "Rawang", postcode: "48000" },
];
const BANKS = ["Maybank", "CIMB Bank", "Public Bank", "RHB Bank", "Hong Leong Bank", "Bank Islam", "AmBank", "Bank Rakyat", "BSN"];
const FOREIGN_BANKS = ["Maybank", "CIMB Bank", "BSN"];

// ───────────────────────────── PRNG ─────────────────────────────

function makeRng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T,>(arr: readonly T[]) => arr[Math.floor(next() * arr.length)],
    chance: (p: number) => next() < p,
  };
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

// ───────────────────────────── Builder ─────────────────────────────

type Slot = { key: string; pos: PositionDef; index: number; historical?: Leaver };

function productionLine(slot: Slot): { line: number; leader: "A" | "B" } | null {
  const i = slot.index;
  switch (slot.pos.code) {
    case "PRD-SUP": return { line: i + 1, leader: "A" };
    case "PRD-LL": return { line: Math.floor(i / 2) + 1, leader: i % 2 === 0 ? "A" : "B" };
    case "PRD-MOP": {
      const bounds = [8, 16, 23, 30]; // 8, 8, 7, 7 per line
      const line = bounds.findIndex((b) => i < b);
      const start = line === 0 ? 0 : bounds[line - 1];
      return { line: line + 1, leader: (i - start) % 2 === 0 ? "A" : "B" };
    }
    case "PRD-AOP": return { line: Math.floor(i / 3) + 1, leader: i % 3 === 1 ? "B" : "A" };
    case "PRD-POP": return { line: i + 1, leader: "B" };
    case "PRD-TEC": return { line: [1, 1, 2, 2, 3, 4][i], leader: "A" };
    default: return null;
  }
}

/** Reporting line, team label, work schedule and rotation offset for an active slot. */
function placement(slot: Slot): { managerKey: string | null; team: string | null; schedule: ScheduleCode; rotationOffset: number | null } {
  const { pos, index: i } = slot;
  const dept = pos.dept;
  const head = POSITIONS.find((p) => p.dept === dept && (p.level === "HEAD" || p.level === "EXEC"))!;
  const headKey = `${head.code}#0`;
  const base = DEPT_SCHEDULE[dept];

  if (pos.level === "EXEC") return { managerKey: pos.code === "MG-GM" ? null : "MG-GM#0", team: null, schedule: "STD", rotationOffset: null };
  if (pos.level === "HEAD") return { managerKey: HEAD_REPORTS_TO[dept], team: null, schedule: base, rotationOffset: null };

  if (dept === "PROD") {
    const pl = productionLine(slot)!;
    const rot = pl.line === 1 ? null : pl.line - 2; // Line 1 fixed day; Lines 2–4 rotate with staggered offsets
    const schedule: ScheduleCode = pl.line === 1 ? "PROD_DAY" : "PROD_ROT";
    const team = `Line ${pl.line}${pos.level === "SUP" || pos.code === "PRD-TEC" ? "" : ` · Team ${pl.line}${pl.leader}`}`;
    if (pos.code === "PRD-SUP") return { managerKey: headKey, team, schedule, rotationOffset: rot };
    if (pos.code === "PRD-LL" || pos.code === "PRD-TEC") return { managerKey: `PRD-SUP#${pl.line - 1}`, team, schedule, rotationOffset: rot };
    const leaderIdx = (pl.line - 1) * 2 + (pl.leader === "A" ? 0 : 1);
    return { managerKey: `PRD-LL#${leaderIdx}`, team, schedule, rotationOffset: rot };
  }
  if (dept === "WH") {
    if (pos.code === "WH-SUP") return { managerKey: headKey, team: `Shift team ${i === 0 ? "A" : "B"}`, schedule: "WH_ROT", rotationOffset: i };
    if (pos.code === "WH-STK" || pos.code === "WH-FORK") {
      const t = i % 2;
      return { managerKey: `WH-SUP#${t}`, team: `Shift team ${t === 0 ? "A" : "B"}`, schedule: "WH_ROT", rotationOffset: t };
    }
    return { managerKey: headKey, team: "Inventory control", schedule: "OPS", rotationOffset: null };
  }
  if (dept === "QC") {
    if (pos.code === "QC-SUP") return { managerKey: headKey, team: i === 0 ? "Inspection — day" : "Inspection — shift cover", schedule: i === 0 ? "OPS" : "PROD_ROT", rotationOffset: i === 0 ? null : 0 };
    if (pos.code === "QC-QI") {
      const t = i < 4 ? 0 : 1;
      return t === 0
        ? { managerKey: "QC-SUP#0", team: "Inspection — day", schedule: "OPS", rotationOffset: null }
        : { managerKey: "QC-SUP#1", team: "Inspection — shift cover", schedule: "PROD_ROT", rotationOffset: [0, 1, 2, 1][i - 4] };
    }
    return { managerKey: headKey, team: pos.code === "QC-LAB" ? "Laboratory" : "Quality assurance", schedule: "OPS", rotationOffset: null };
  }
  if (dept === "MAINT") {
    if (pos.code === "MNT-SUP") return { managerKey: headKey, team: null, schedule: "OPS", rotationOffset: null };
    const rotating = (pos.code === "MNT-MECH" && i >= 3) || (pos.code === "MNT-ELEC" && i >= 2);
    const offset = pos.code === "MNT-MECH" ? i - 3 : i - 1;
    return { managerKey: "MNT-SUP#0", team: rotating ? "Shift breakdown cover" : "Preventive maintenance", schedule: rotating ? "PROD_ROT" : "OPS", rotationOffset: rotating ? offset : null };
  }
  return { managerKey: headKey, team: null, schedule: base, rotationOffset: null };
}

export type Workforce = { people: Person[]; byKey: Map<string, Person> };

export function buildWorkforce(today: ISODate, m1End: ISODate): Workforce {
  const rng = makeRng(20261208);
  const usedNames = new Set<string>();
  const usedEmails = new Set<string>();

  // Slots: active positions, then historical (leavers)
  const slots: Slot[] = [];
  for (const pos of POSITIONS) for (let i = 0; i < pos.count; i++) slots.push({ key: `${pos.code}#${i}`, pos, index: i });
  for (const l of LEAVERS) {
    const code = l.slot.split("#")[0];
    const pos = POSITIONS.find((p) => p.code === code)!;
    slots.push({ key: l.slot, pos, index: 0, historical: l });
  }

  const personaBySlot = new Map(PERSONAS.map((p) => [p.slot, p]));
  for (const l of LEAVERS) if (l.persona) personaBySlot.set(l.slot, l.persona);
  for (const p of personaBySlot.values()) {
    usedNames.add(`${p.first} ${p.last}`);
    if (p.email) usedEmails.add(p.email);
  }

  const people: Person[] = [];
  let serial = 0;
  for (const slot of slots) {
    serial++;
    const persona = personaBySlot.get(slot.key);
    const pos = slot.pos;
    const level = pos.level;

    // Ethnicity & gender
    const foreign = FOREIGN_SLOTS[slot.key];
    const ethnicity: Ethnicity = persona?.ethnicity ?? foreign ?? (() => {
      const r = rng.next();
      return r < 0.56 ? "MALAY" : r < 0.79 ? "CHINESE" : r < 0.95 ? "INDIAN" : "BORNEO";
    })();
    const femaleShare: Record<string, number> = {
      "PRD-MOP": 0.3, "PRD-AOP": 0.7, "PRD-POP": 0.65, "PRD-TEC": 0.1, "PRD-LL": 0.3, "PRD-SUP": 0.25, "QC-QI": 0.7, "QC-LAB": 0.6, "WH-FORK": 0, "WH-STK": 0.2,
      "LOG-DRV": 0, "MNT-MECH": 0, "MNT-ELEC": 0, "HR-EXE": 0.75, "HR-AST": 0.8, "HR-PAY": 0.7, "FIN-AEX": 0.7, "FIN-AST": 0.8, "ADM-AST": 0.8, "ADM-EXE": 0.7,
    };
    let gender: "MALE" | "FEMALE" = persona?.gender ?? (rng.chance(femaleShare[pos.code] ?? 0.4) ? "FEMALE" : "MALE");
    if (foreign && !persona) gender = "MALE";
    if (ON_LEAVE_SLOTS[slot.key] === "MAT") gender = "FEMALE";

    // Name
    let first = persona?.first ?? "";
    let last = persona?.last ?? "";
    if (!persona) {
      const pool = NAMES[ethnicity];
      for (let attempt = 0; attempt < 200; attempt++) {
        first = rng.pick(gender === "MALE" ? pool.male : pool.female);
        last = rng.pick(pool.last);
        if (!usedNames.has(`${first} ${last}`)) break;
        if (attempt === 199) throw new Error(`Name pool exhausted for ${ethnicity}`);
      }
      usedNames.add(`${first} ${last}`);
    }

    const citizenship = persona?.citizenship ?? (foreign ? "NON_CITIZEN" : "CITIZEN");
    const nationality = persona?.nationality ?? NAMES[ethnicity].nationality;

    // Age & dates
    const ageRange: Record<Level, [number, number]> = { EXEC: [45, 56], HEAD: [36, 54], SUP: [30, 50], LEAD: [27, 45], STAFF: [20, 46] };
    const [amin, amax] = foreign ? [22, 38] : pos.code.endsWith("-AST") || pos.code === "PRD-POP" ? [20, 35] : ageRange[level];
    const birthYear = Number(today.slice(0, 4)) - rng.int(amin, amax);
    const dob = persona?.dob ?? isoOf(birthYear, rng.int(1, 12), rng.int(1, 28));

    const recentDays = RECENT_HIRES[slot.key];
    let join: ISODate;
    if (persona?.join) join = persona.join;
    else if (recentDays !== undefined) join = addDaysISO(today, -recentDays);
    else if (TEMPORARY_SLOTS.has(slot.key)) join = addDaysISO(today, -rng.int(100, 230));
    else {
      const earliestByLevel: Record<Level, number> = { EXEC: 2010, HEAD: 2010, SUP: 2011, LEAD: 2013, STAFF: 2014 };
      const minYear = Math.max(earliestByLevel[level], Number(dob.slice(0, 4)) + 19, foreign ? 2021 : 0);
      const maxYear = level === "STAFF" ? 2026 : level === "LEAD" ? 2024 : 2023;
      const y = rng.int(Math.min(minYear, maxYear), maxYear);
      join = isoOf(y, y === 2026 ? rng.int(1, 5) : rng.int(1, 12), rng.int(1, 28));
    }

    // Employment type
    let type: EmpType = persona?.type ?? "PERMANENT";
    if (!persona?.type) {
      if (foreign || CONTRACT_SLOTS.has(slot.key)) type = "CONTRACT";
      else if (TEMPORARY_SLOTS.has(slot.key)) type = "TEMPORARY";
      if (slot.historical?.empType) type = slot.historical.empType;
    }
    let contractEnd: ISODate | null = persona?.contractEnd ?? null;
    if (!contractEnd && type === "CONTRACT") contractEnd = foreign ? addDaysISO(join, 365 * 3) : addDaysISO(join, 365 * 2);
    if (!contractEnd && type === "TEMPORARY") contractEnd = addDaysISO(join, 270);
    if (contractEnd && contractEnd <= today && !slot.historical) contractEnd = addDaysISO(contractEnd, 365 * 2); // renewed

    // Status & lifecycle
    const probationEnd = persona?.probationEnd ?? addDaysISO(join, type === "TEMPORARY" ? 60 : 90);
    let status: EmpStatus = persona?.status ?? (probationEnd > today ? "PROBATION" : "ACTIVE");
    if (ON_LEAVE_SLOTS[slot.key]) status = "ON_LEAVE";
    let exit: Person["exit"] = null;
    if (slot.historical) {
      const l = slot.historical;
      const exitDate = l.exitDaysAgo === "M1_END" ? m1End : addDaysISO(today, -l.exitDaysAgo);
      exit = { date: exitDate, type: l.type, reason: l.reason };
      status = l.type === "TERMINATION" ? "TERMINATED" : "RESIGNED";
      if (!persona?.join) {
        // Leavers joined before they left; probation failures joined ~4 months earlier.
        join = l.reason.includes("probation") ? addDaysISO(exitDate, -110) : addDaysISO(exitDate, -rng.int(400, 2200));
      }
      if (type === "TEMPORARY") {
        join = addDaysISO(exitDate, -270);
        contractEnd = exitDate;
      }
    }
    const probationEndFinal = slot.historical ? addDaysISO(join, 90) : probationEnd;
    const confirmed = status === "PROBATION" || (slot.historical && probationEndFinal >= exit!.date) ? null : probationEndFinal;

    // Family
    const age = Number(today.slice(0, 4)) - Number(dob.slice(0, 4));
    const marital = persona?.marital ?? (ON_LEAVE_SLOTS[slot.key] === "MAT" ? "MARRIED" : age >= 30 ? (rng.chance(0.75) ? "MARRIED" : rng.chance(0.1) ? "DIVORCED" : "SINGLE") : rng.chance(0.25) ? "MARRIED" : "SINGLE");
    const children = persona?.children ?? (marital === "MARRIED" ? rng.int(0, 3) : 0);
    const spouseWorking = persona?.spouseWorking ?? (marital === "MARRIED" ? rng.chance(0.6) : true);
    const zakat = persona?.zakat ?? (ethnicity === "MALAY" && citizenship === "CITIZEN" && level !== "STAFF" && rng.chance(0.25) ? rng.pick([20, 30, 50, 80]) : 0);

    // Pay
    const [pmin, pmax] = foreign ? [1700, 1950] : pos.pay;
    let basic = persona?.basic ?? Math.round((pmin + (pmax - pmin) * rng.next()) / 10) * 10;
    if (recentDays !== undefined && !persona) basic = Math.round((pmin + (pmax - pmin) * 0.15) / 10) * 10;
    const place = placement(slot.historical ? { ...slot, index: 0 } : slot);
    const allowances: [string, number][] = [];
    if (level === "EXEC") allowances.push(["FIXED_ALW", pos.code === "MG-GM" ? 3000 : 1500], ["TRAVEL_ALW", pos.code === "MG-GM" ? 1500 : 800], ["PHONE_ALW", 200]);
    else if (level === "HEAD") allowances.push(["FIXED_ALW", Math.round((basic * 0.08) / 50) * 50], ["PHONE_ALW", 150]);
    else if (level === "SUP") allowances.push(["FIXED_ALW", 250], ["PHONE_ALW", 80]);
    else if (level === "LEAD") allowances.push(["PHONE_ALW", 50]);
    if (place.schedule === "PROD_ROT" || place.schedule === "WH_ROT") allowances.push(["SHIFT_ALW", level === "STAFF" ? 200 : 250]);
    if (["PROD", "WH"].includes(pos.dept) && (level === "STAFF" || level === "LEAD") && type !== "TEMPORARY") allowances.push(["ATTEND_ALW", 100]);
    if (pos.code === "QC-QI" || pos.code === "QC-LAB") allowances.push(["ATTEND_ALW", 80]);
    if (pos.code === "SLS-EXE") allowances.push(["TRAVEL_ALW", 400]);
    if (pos.code === "LOG-DRV") allowances.push(["TRAVEL_ALW", 250]);
    const otEligible = (level === "STAFF" || level === "LEAD" || level === "SUP") && basic <= 4000;

    // Identity & contact (all fictional)
    const male = gender === "MALE";
    const icNumber = citizenship === "NON_CITIZEN" ? null : `${dob.slice(2, 4)}${dob.slice(5, 7)}${dob.slice(8, 10)}-99-${pad(1000 + serial * 2 + (male ? 1 : 0), 4)}`;
    const passportNo = citizenship === "NON_CITIZEN" ? `XD${pad(4100000 + serial * 137, 7)}` : null;
    const emailLocal = (() => {
      const clean = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
      const honorific = new Set(["muhammad", "mohd", "mohamad", "ahmad", "nur", "nurul", "siti", "nik", "wan", "puteri", "nor", "md", "abdul"]);
      const parts = first.split(" ");
      const given = persona ? parts[0] : honorific.has(clean(parts[0])) && parts.length > 1 ? parts[1] : parts[0];
      return `${clean(given)}.${clean(last.split(" ")[0])}`;
    })();
    let email = persona?.email ?? `${emailLocal}@${DOMAIN}`;
    for (let n = 2; usedEmails.has(email) && !persona?.email; n++) email = `${emailLocal}${n}@${DOMAIN}`;
    usedEmails.add(email);
    const cityPick = rng.pick(CITIES);
    const address = foreign
      ? { line1: `Asrama Pekerja TTR, Blok ${rng.pick(["A", "B"])}-${rng.int(1, 4)}-${pad(rng.int(1, 12))}`, line2: "Jalan Contoh Industri 3, Kawasan Perindustrian Demo", city: "Shah Alam", state: "Selangor", postcode: "40000" }
      : { line1: `No. ${rng.int(1, 88)}, Jalan Contoh ${rng.int(1, 30)}/${rng.int(1, 12)}`, line2: `Taman Demo ${rng.pick(["Indah", "Jaya", "Permai", "Sentosa", "Bestari", "Harmoni"])}`, city: cityPick.city, state: "Selangor", postcode: cityPick.postcode };
    const ecPool = NAMES[ethnicity];
    const ecRel = marital === "MARRIED" ? "Spouse" : rng.pick(["Parent", "Sibling", "Parent"]);
    const ecGender = ecRel === "Spouse" ? (male ? "FEMALE" : "MALE") : rng.chance(0.5) ? "FEMALE" : "MALE";
    const emergency = {
      name: `${rng.pick(ecGender === "MALE" ? ecPool.male : ecPool.female)} ${rng.pick(ecPool.last)}`,
      relationship: ecRel,
      phone: foreign ? `+${rng.pick(["977", "880", "62", "95"])} 000 ${pad(serial, 3)} ${pad(rng.int(0, 9999), 4)}` : `+60 1${rng.int(1, 9)}-001 ${pad(rng.int(0, 9999), 4)}`,
    };

    people.push({
      key: slot.key,
      persona: persona?.persona,
      first,
      last,
      gender,
      ethnicity,
      dob,
      citizenship,
      nationality,
      marital,
      spouseWorking,
      children,
      zakat,
      dept: pos.dept,
      pos: pos.code,
      level,
      managerKey: place.managerKey,
      team: place.team,
      schedule: place.schedule,
      rotationOffset: place.rotationOffset,
      type,
      status,
      join,
      probationEnd: probationEndFinal,
      confirmed,
      contractEnd,
      exit,
      basic,
      allowances,
      otEligible,
      email,
      role: persona?.role ?? "EMPLOYEE",
      icNumber,
      passportNo,
      epfNumber: `EPF-DEMO-${pad(serial, 5)}`,
      socsoNumber: `SOC-DEMO-${pad(serial, 5)}`,
      taxNumber: `SG ${20000000000 + serial * 7919}`,
      phone: `+60 1${(serial % 9) + 1}-000 ${pad(serial * 7, 4)}`,
      personalEmail: `${emailLocal.replace(".", "")}${serial}@mail.example`,
      address,
      bank: { name: rng.pick(foreign ? FOREIGN_BANKS : BANKS), accountNo: `99${pad(serial * 104729, 10)}` },
      emergency,
      isHistorical: !!slot.historical,
    });
  }

  const byKey = new Map(people.map((p) => [p.key, p]));
  // Anyone with direct reports (and no stronger role) gets the Department Manager role.
  for (const p of people) {
    if (p.isHistorical || !p.managerKey) continue;
    const mgr = byKey.get(p.managerKey);
    if (!mgr) throw new Error(`Unknown manager slot ${p.managerKey} for ${p.key}`);
    if (mgr.role === "EMPLOYEE") mgr.role = "MANAGER";
  }
  validateWorkforce(people, byKey);
  return { people, byKey };
}

/** Structural checks that run before anything is written. Throws on the first problem. */
function validateWorkforce(people: Person[], byKey: Map<string, Person>) {
  const active = people.filter((p) => !p.isHistorical);
  if (active.length !== 185) throw new Error(`Expected 185 active employees, built ${active.length}`);
  for (const d of DEPARTMENTS) {
    const n = active.filter((p) => p.dept === d.code).length;
    if (n !== d.target) throw new Error(`${d.name}: expected ${d.target}, built ${n}`);
  }
  const emails = new Set(people.map((p) => p.email));
  if (emails.size !== people.length) throw new Error("Duplicate work emails in demo workforce");
  // No cycles; every chain ends at the General Manager.
  for (const p of active) {
    const seen = new Set<string>([p.key]);
    let cur = p.managerKey;
    while (cur) {
      if (seen.has(cur)) throw new Error(`Circular reporting line at ${p.key}`);
      seen.add(cur);
      cur = byKey.get(cur)!.managerKey;
    }
  }
  for (const role of ["SUPER_ADMIN", "HR_ADMIN", "HR_EXECUTIVE"] as const) {
    if (people.filter((p) => p.role === role).length !== 1) throw new Error(`Expected exactly one ${role} demo account`);
  }
}
