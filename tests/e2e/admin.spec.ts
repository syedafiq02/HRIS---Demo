import { expect, test } from "@playwright/test";
import { expectToast, login } from "./helpers";

test.describe("administration", () => {
  test("super admin creates a custom role and deletes it again", async ({ page }) => {
    const key = `TEST_AUDITOR_${Date.now().toString(36).toUpperCase().replace(/[^A-Z]/g, "")}`;
    await login(page, "admin");
    await page.goto("/admin/roles");
    await page.getByRole("button", { name: "New role" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name").fill("E2E Auditor");
    await dialog.getByLabel("Key").fill(key);
    await dialog.getByText("View audit logs and security events").click();
    await dialog.getByRole("button", { name: "Save role" }).click();
    await expectToast(page, "Role saved", 45_000);

    const row = page.getByRole("row").filter({ hasText: key });
    await expect(row).toContainText("System 1/4");
    await row.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expectToast(page, "Role deleted");
    await expect(page.getByRole("row").filter({ hasText: key })).toHaveCount(0);
  });

  test("system roles cannot be deleted and the last administrator is protected", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/roles");
    const row = page.getByRole("row").filter({ hasText: "SUPER_ADMIN" });
    await expect(row.getByRole("button", { name: "Delete" })).toHaveCount(0);
    // Removing role.manage from the only admin role is refused by the server.
    await row.getByRole("button", { name: "Edit" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Manage roles and permissions").click();
    await dialog.getByRole("button", { name: "Save role" }).click();
    await expectToast(page, /would leave no administrator/);
  });

  test("preferences save and are audited", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/settings?tab=preferences");
    await page.getByLabel("Review reminder (days before due)").locator("xpath=ancestor::form").getByRole("button", { name: "Save" }).click();
    await expectToast(page, "Settings saved");
    await page.goto("/admin/audit?q=SETTINGS_UPDATED");
    await expect(page.getByText("Updated notifications settings").first()).toBeVisible();
  });

  test("invalid settings are rejected with a field message", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/settings?tab=preferences");
    const input = page.getByLabel("Daily rate divisor");
    await input.fill("5");
    await input.locator("xpath=ancestor::form").getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(/greater than or equal to 20|at least 20|>=20/i)).toBeVisible();
  });

  test("HR admin sees only the configuration tabs it is allowed", async ({ page }) => {
    await login(page, "hr");
    await page.goto("/admin/settings");
    await expect(page.getByRole("tab", { name: "Leave types" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Company" })).toHaveCount(0);
    await page.goto("/admin/settings?tab=company");
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
  });
});
