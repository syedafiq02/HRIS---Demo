import { expect, test } from "@playwright/test";
import { login } from "./helpers";

const FORBIDDEN = "You don't have access to this page";

test.describe("role-based access (enforced on the server)", () => {
  test("employee cannot open HR or admin screens", async ({ page }) => {
    await login(page, "employee");
    for (const path of ["/employees", "/payroll", "/admin/users", "/admin/audit", "/reports/statutory"]) {
      await page.goto(path);
      await expect(page.getByText(FORBIDDEN), path).toBeVisible();
    }
    await page.goto("/dashboard");
    await expect(page.getByRole("navigation").getByText("Administration")).toHaveCount(0);
  });

  test("employee cannot download someone else's file or payslip by URL", async ({ page }) => {
    await login(page, "employee");
    const res = await page.request.get("/api/payslips/00000000-0000-4000-8000-000000000000/pdf");
    expect([403, 404]).toContain(res.status());
  });

  test("manager sees the team but not payroll or administration", async ({ page }) => {
    await login(page, "manager");
    await page.goto("/employees");
    await expect(page.getByRole("heading", { name: "My Team" })).toBeVisible();
    for (const path of ["/payroll", "/admin/users", "/admin/settings", "/reports/statutory"]) {
      await page.goto(path);
      await expect(page.getByText(FORBIDDEN), path).toBeVisible();
    }
  });

  test("HR admin can open HR screens but not user administration", async ({ page }) => {
    await login(page, "hr");
    await page.goto("/employees");
    await expect(page.getByRole("heading", { name: "Employees" })).toBeVisible();
    await page.goto("/admin/users");
    await expect(page.getByText(FORBIDDEN)).toBeVisible();
  });
});
