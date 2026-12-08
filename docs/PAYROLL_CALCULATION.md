# Payroll Calculation — TTR PeopleHub

> **Read first.**
> - PeopleHub **calculates** contributions and Monthly Tax Deduction (PCB/MTD) and **prepares data** for submission. It does **not** submit anything to KWSP, PERKESO or LHDN, and it is not certified by them.
> - The statutory parameters shipped with the system encode the published methods as understood during development. They are seeded as **unverified**, and every payroll run shows a warning until an authorised person verifies them.
> - Before live payroll, verify each version against the official KWSP Third Schedule, PERKESO contribution tables (Act 4, Act 800), and the LHDN *Specification for MTD Calculations Using Computerised Calculation Method* for the year. Then mark it verified, or publish a corrected version.

Code: [`src/server/payroll/engine.ts`](../src/server/payroll/engine.ts) (pay assembly), [`statutory.ts`](../src/server/payroll/statutory.ts) (EPF, SOCSO, EIS, PCB), [`defaults.ts`](../src/server/payroll/defaults.ts) (initial rule versions). All arithmetic is in **integer sen**.

## 1. Pay assembly (per employee, per month)

| Step | Rule |
|---|---|
| Basic | Monthly basic × (calendar days employed ÷ calendar days in period). Proration applies only to joiners and leavers; a warning is shown. |
| Recurring items | Fixed allowances and deductions in the salary structure, prorated like basic. |
| Ordinary rate of pay | Daily = basic ÷ **26** (configurable); hourly = daily ÷ **8** normal hours (configurable). |
| Unpaid leave and absence | −(daily rate × days), capped at the prorated basic. Absence counts only if *Deduct unpaid absence* is on. Reduces statutory wages. |
| Overtime | Approved claims grouped by multiplier: hourly rate × multiplier × hours. Multipliers: 1.5× normal day, 2× rest day, 3× public holiday (Employment Act 1955 s.60A(3)). |
| One-off items | Variable earnings and deductions entered for the period (bonus, commission, claims, recoveries). |
| Gross | Sum of all earning lines (including the negative unpaid line). |

Each component carries flags that decide which wage bases it enters: `epfApplicable`, `socsoApplicable`, `eisApplicable`, `taxable` and `isAdditionalRemuneration`. Wage bases are summed by flag and floored at 0.

**Net pay** = gross − (EPF employee + SOCSO employee + EIS employee + PCB + zakat + other deductions).
**Employer cost** = gross + EPF employer + SOCSO employer + EIS employer.

## 2. EPF (KWSP), version `EPF-2025.10`

**Method (Third Schedule wage bands):**

- For wages up to RM20,000, the rate is applied to the **upper limit of the wage band**:
  - RM20 bands up to RM5,000;
  - RM100 bands above RM5,000.
- Above RM20,000 the rate is applied to the exact wage.
- Each share is **rounded up to the next ringgit**.
- Wages of RM10 or less pay nothing.

| Category | Employee | Employer (wage ≤ RM5,000) | Employer (> RM5,000) |
|---|---|---|---|
| Malaysian or PR below 60 | 11% | 13% | 12% |
| Malaysian aged 60 and above | 0% | 4% | 4% |
| PR aged 60 and above | 5.5% | 6.5% | 6% |
| Non-Malaysian (from October 2025 wages) | 2% | 2% | 2% |

An employee can have a higher voluntary employee rate (override). For PCB, EPF is split between normal remuneration (K1) and additional remuneration (Kt).

## 3. SOCSO (PERKESO), version `SOCSO-2024.10`

- **Wage ceiling** RM6,000.
- **Default method:** the rate is applied to the **mid-point of the wage band** and rounded to the nearest 5 sen. Bands are the irregular low bands (to RM30, 50, 70, 100, 140, 200 and 300), then RM100 steps.
- **Official table override:** if a rule version includes a `table`, the official amounts are used directly. Loading the official table is recommended.

| Category | Employee | Employer |
|---|---|---|
| First category, below 60 (injury + invalidity) | 0.5% | 1.75% |
| Second category, 60 and above (injury only) | 0% | 1.25% |
| Foreign worker (injury only) | 0% | 1.25% |

## 4. EIS (SIP), version `EIS-2024.10`

0.2% employee + 0.2% employer. Same band method and RM6,000 ceiling as SOCSO. Covers Malaysian citizens and PRs aged 18–59, unless marked exempt.

## 5. PCB / MTD, version `PCB-YA2025` (LHDN computerised method)

Notation follows the LHDN specification. `n` is the number of remaining months (12 − current month).

```
K   = min(accumulated EPF of previous months, EPF relief cap RM4,000)
K1  = min(EPF on this month's normal remuneration, cap − K)
Kt  = min(EPF on this month's additional remuneration, cap − K − K1)
K2  = min(K1, (cap − K − K1) / n)                       (estimated EPF for remaining months)
D,S,DU,SU,QC = individual RM9,000; spouse RM4,000 (category 2); disabled self RM7,000;
               disabled spouse RM6,000 (category 2); child relief (categories 2 and 3)

P   = [ΣY − K] + [Y1 − K1] + [(Y1 − K2) × n] + [Yt − Kt] − (D + S + DU + SU + QC)
Annual tax  = progressive schedule on P − rebate (RM400, plus RM400 for category 2) when P ≤ RM35,000
MTD (normal) = (annual tax on P with Yt = 0 − (Z + X)) / (n + 1)       → rounded up to 5 sen
MTD (additional) = annual tax on P with Yt − (X + Z + MTD normal × (n + 1))   → rounded up to 5 sen
Total MTD = normal + additional − zakat paid this month; nil if below RM10
```

- **Tax categories:** 1 = single; 2 = married, spouse not working; 3 = married with spouse working, divorced or widowed.
- **Schedule (YA2025):**

  | Chargeable income | Rate |
  |---|---|
  | RM0–5,000 | 0% |
  | RM5,001–20,000 | 1% |
  | RM20,001–35,000 | 3% |
  | RM35,001–50,000 | 6% |
  | RM50,001–70,000 | 11% |
  | RM70,001–100,000 | 19% |
  | RM100,001–400,000 | 25% |
  | RM400,001–600,000 | 26% |
  | RM600,001–2,000,000 | 28% |
  | Above RM2,000,000 | 30% |

- **Non-residents:** a flat 30% of the month's taxable remuneration.
- **Year to date** (ΣY, X, Z and so on) comes from finalised runs in the year plus **YTD opening balances** entered for a mid-year go-live or a new joiner's prior employer (TP3).
- **Not modelled:** TP1 (additional reliefs) and TP2 (benefits in kind) declarations beyond child relief, disability and zakat; the PCB for returning experts or knowledge workers; and the special treatment of tax borne by the employer. Handle these manually or extend the parameter set.

## 6. Worked example (computed by the engine)

January 2026; Malaysian, age 30, resident, category 1, no YTD. Basic RM5,500 plus a fixed allowance of RM500, both subject to EPF, SOCSO, EIS and tax.

| Item | Calculation | Amount (RM) |
|---|---|---|
| Gross | 5,500 + 500 | **6,000.00** |
| EPF employee | 11% × 6,000 (band upper limit), rounded up | 660.00 |
| EPF employer | 12% × 6,000 (wage > RM5,000) | 720.00 |
| SOCSO employee | 0.5% × 5,950 (band 5,900–6,000 mid-point) | 29.75 |
| SOCSO employer | 1.75% × 5,950 = 104.125 → nearest 5 sen | 104.15 |
| EIS employee / employer | 0.2% × 5,950 | 11.90 / 11.90 |
| PCB | n = 11; K2 = min(660, 3,340 ÷ 11) = 303.64; P = 5,340 + (6,000 − 303.64) × 11 − 9,000 = 59,000; tax = 2,490; 2,490 ÷ 12 = 207.50 | 207.50 |
| **Net pay** | 6,000 − 660 − 29.75 − 11.90 − 207.50 | **5,090.85** |
| Employer cost | 6,000 + 720 + 104.15 + 11.90 | 6,836.05 |

The unit suite (`tests/unit/statutory.test.ts` and `payroll-engine.test.ts`) checks these methods with hand-computed cases.

## 7. Versioning and traceability

- Each statutory scheme (`StatutoryRule`) has **versions** with `effectiveFrom`, `effectiveTo`, JSON `parameters` (validated by Zod), a `sourceReference` and `isVerified`.
- A run uses the version effective on the period's **end date**. Each statutory deduction line stores the `ruleVersionId` it was computed with.
- To change rates, create a **new version** with a new effective date (Payroll → Statutory rules). Never edit a version that a finalised payroll has used.
- Each payroll item stores an immutable `snapshot` (employee details, masked identifiers) and `calculation` (inputs, wage bases, PCB detail). Payslips are rendered from these, so later master-data changes never alter issued payslips.

## 8. Outputs

| Output | Where |
|---|---|
| Payslip (HTML, print, PDF) | Payslips; Payroll → run → employee |
| Payroll register | Reports → Payroll Register (XLSX, PDF) |
| Monthly statutory contributions (EPF, SOCSO, EIS, PCB) | Reports → Statutory Contributions. Use the figures to prepare KWSP, PERKESO and LHDN e-submissions. |
| Annual remuneration (EA and C.P.8D basis) | Reports → Annual Remuneration. Gives the figures for EA forms and C.P.8D or Form E; the official form layouts are not generated. |
| Bank payment file | Not generated. |
