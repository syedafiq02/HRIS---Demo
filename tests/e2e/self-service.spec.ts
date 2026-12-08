import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test.describe("employee self-service", () => {
  test("employee views a payslip and downloads it as PDF", async ({ page }) => {
    await login(page, "employee");
    await page.goto("/payslips");
    const link = page.locator('a[href^="/payslips/"]').first();
    await expect(link).toBeVisible();
    await link.click();
    await expect(page.getByText("NET PAY", { exact: false }).first()).toBeVisible();

    const href = await page.locator('a[href^="/api/payslips/"]').first().getAttribute("href");
    expect(href).toBeTruthy();
    const res = await page.request.get(href!);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("application/pdf");
    expect(res.headers()["cache-control"]).toContain("no-store");
    const body = await res.body();
    expect(body.subarray(0, 5).toString()).toBe("%PDF-");
  });

  test("employee sees own leave balances and the application form", async ({ page }) => {
    await login(page, "employee");
    await page.goto("/leave");
    await expect(page.getByText("Annual Leave").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /apply/i }).first()).toBeVisible();
  });

  test("announcements and notifications are reachable", async ({ page }) => {
    await login(page, "employee");
    await page.goto("/announcements");
    await expect(page.getByRole("heading", { name: "Announcements" })).toBeVisible();
    await page.goto("/notifications");
    await expect(page.getByRole("heading", { name: "Notifications" })).toBeVisible();
  });
});
