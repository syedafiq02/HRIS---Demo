import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { ForbiddenError } from "@/lib/errors";
import { applyLeave, cancelLeave, decideLeave } from "@/server/services/leave";
import { as, employeeIdOf, leaveTypeId, USERS, workingDay } from "./helpers";

async function balance(email: string, code: string, year: number) {
  const b = await db.leaveBalance.findUniqueOrThrow({
    where: { employeeId_leaveTypeId_year: { employeeId: await employeeIdOf(email), leaveTypeId: await leaveTypeId(code), year } },
  });
  return { taken: Number(b.taken), pending: Number(b.pending), entitled: Number(b.entitled) };
}

describe("leave workflow (Employee → Manager → HR)", () => {
  it("reserves days while pending and deducts only on final HR approval", async () => {
    const emp = await as(USERS.employee);
    const start = await workingDay("2027-02-15");
    const end = await workingDay(start, 2); // 3 working days
    const before = await balance(USERS.employee, "AL", 2027).catch(() => null);

    const req = await applyLeave(emp, { leaveTypeId: await leaveTypeId("AL"), startDate: start, endDate: end, dayPortion: "FULL", reason: "Family holiday" });
    expect(req.status).toBe("PENDING_MANAGER");
    expect(Number(req.days)).toBe(3);
    const pendingBal = await balance(USERS.employee, "AL", 2027);
    expect(pendingBal.pending).toBe((before?.pending ?? 0) + 3);
    expect(pendingBal.taken).toBe(before?.taken ?? 0);

    // HR cannot skip the manager stage…
    await expect(decideLeave(await as(USERS.hrAdmin), req.id, true, null)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await decideLeave(await as(USERS.manager), req.id, true, "OK")).toBe("PENDING_HR");
    expect((await balance(USERS.employee, "AL", 2027)).taken).toBe(before?.taken ?? 0);

    expect(await decideLeave(await as(USERS.hrAdmin), req.id, true, null)).toBe("APPROVED");
    const after = await balance(USERS.employee, "AL", 2027);
    expect(after.taken).toBe((before?.taken ?? 0) + 3);
    expect(after.pending).toBe(before?.pending ?? 0);
    const tx = await db.leaveTransaction.findFirstOrThrow({ where: { leaveRequestId: req.id, type: "DEDUCTION" } });
    expect(Number(tx.days)).toBe(-3);
    expect(await db.leaveApproval.count({ where: { leaveRequestId: req.id } })).toBe(2);

    // Cancelling approved future leave restores the balance with a reversal transaction.
    await cancelLeave(emp, req.id, "Plans changed");
    expect((await balance(USERS.employee, "AL", 2027)).taken).toBe(before?.taken ?? 0);
    expect(await db.leaveTransaction.count({ where: { leaveRequestId: req.id, type: "REVERSAL" } })).toBe(1);
  });

  it("rejects overlapping applications", async () => {
    const emp = await as(USERS.linePeer);
    const d = await workingDay("2027-03-01");
    const al = await leaveTypeId("AL");
    await applyLeave(emp, { leaveTypeId: al, startDate: d, endDate: d, dayPortion: "FULL", reason: "Errand" });
    await expect(applyLeave(emp, { leaveTypeId: al, startDate: d, endDate: d, dayPortion: "PM", reason: "Errand again" })).rejects.toThrow(/overlaps/);
  });

  it("enforces the overlap rule in the database too (exclusion constraint)", async () => {
    const employeeId = await employeeIdOf(USERS.linePeer);
    const al = await leaveTypeId("AL");
    const d = new Date("2027-03-22T00:00:00Z");
    await db.leaveRequest.create({ data: { employeeId, leaveTypeId: al, startDate: d, endDate: d, days: "1.0", reason: "x", status: "PENDING_HR" } });
    await expect(db.leaveRequest.create({ data: { employeeId, leaveTypeId: al, startDate: d, endDate: d, days: "1.0", reason: "y", status: "APPROVED" } })).rejects.toThrow();
  });

  it("rejects insufficient balance, wrong-gender leave types, notice and half-day rules", async () => {
    const emp = await as(USERS.engineer); // male
    await expect(applyLeave(emp, { leaveTypeId: await leaveTypeId("MAT"), startDate: "2027-04-05", endDate: "2027-04-09", dayPortion: "FULL", reason: "n/a" })).rejects.toThrow(/not applicable/);
    await expect(applyLeave(emp, { leaveTypeId: await leaveTypeId("AL"), startDate: "2027-04-01", endDate: "2027-06-30", dayPortion: "FULL", reason: "Long trip" })).rejects.toThrow(/Insufficient|consecutive/);
    const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
    await expect(applyLeave(emp, { leaveTypeId: await leaveTypeId("AL"), startDate: tomorrow, endDate: tomorrow, dayPortion: "FULL", reason: "Short notice" })).rejects.toThrow(/notice/);
    await expect(applyLeave(emp, { leaveTypeId: await leaveTypeId("PAT"), startDate: "2027-05-03", endDate: "2027-05-03", dayPortion: "AM", reason: "Half" })).rejects.toThrow(/half-day/);
    await expect(applyLeave(emp, { leaveTypeId: await leaveTypeId("AL"), startDate: "2027-05-08", endDate: "2027-05-09", dayPortion: "FULL", reason: "Weekend" })).rejects.toThrow(/no working days/);
  });

  it("prevents approving your own leave and approving outside your team", async () => {
    const mgr = await as(USERS.manager);
    const own = await applyLeave(mgr, { leaveTypeId: await leaveTypeId("AL"), startDate: await workingDay("2027-04-12"), endDate: await workingDay("2027-04-12"), dayPortion: "FULL", reason: "Own" });
    await expect(decideLeave(mgr, own.id, true, null)).rejects.toBeInstanceOf(ForbiddenError);

    const other = await applyLeave(await as(USERS.engineer), { leaveTypeId: await leaveTypeId("AL"), startDate: await workingDay("2027-04-19"), endDate: await workingDay("2027-04-19"), dayPortion: "FULL", reason: "Errand" });
    await expect(decideLeave(mgr, other.id, true, null)).rejects.toThrow(/outside your team/);
  });

  it("requires a reason to reject and releases the reservation", async () => {
    const emp = await as(USERS.employee);
    const d = await workingDay("2027-05-17");
    const req = await applyLeave(emp, { leaveTypeId: await leaveTypeId("AL"), startDate: d, endDate: d, dayPortion: "AM", reason: "Appointment" });
    expect(Number(req.days)).toBe(0.5);
    const pending = (await balance(USERS.employee, "AL", 2027)).pending;
    await expect(decideLeave(await as(USERS.manager), req.id, false, null)).rejects.toThrow(/reason/);
    expect(await decideLeave(await as(USERS.manager), req.id, false, "Team offsite that day")).toBe("REJECTED");
    expect((await balance(USERS.employee, "AL", 2027)).pending).toBe(pending - 0.5);
    await expect(decideLeave(await as(USERS.hrAdmin), req.id, true, null)).rejects.toThrow(/already been decided/);
  });
});
