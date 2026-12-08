import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test.describe("authentication", () => {
  test("unauthenticated users are sent to the login page", async ({ page }) => {
    await page.goto("/employees");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  });

  test("wrong credentials show a generic error", async ({ page }) => {
    await page.goto("/login");
    await page.fill("#email", "nobody@ttraders.example");
    await page.fill("#password", "definitely-wrong-1");
    await page.click("button[type=submit]");
    await expect(page.getByText("Invalid email or password.")).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("employee signs in, sees the dashboard and signs out", async ({ page }) => {
    await login(page, "employee");
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });
});
