import { expect, type Page } from "@playwright/test";

export const DEMO_PASSWORD = process.env.E2E_PASSWORD ?? "PeopleHub@2026";
export const ACCOUNTS = {
  admin: "admin@ttraders.example",
  hr: "hr.admin@ttraders.example",
  hrExec: "hr.exec@ttraders.example",
  manager: "manager@ttraders.example",
  employee: "employee@ttraders.example",
} as const;

export async function login(page: Page, who: keyof typeof ACCOUNTS) {
  await page.goto("/login");
  await page.fill("#email", ACCOUNTS[who]);
  await page.fill("#password", DEMO_PASSWORD);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60_000 });
}

/** Asserts a sonner toast with the given text appears. */
export async function expectToast(page: Page, text: string | RegExp, timeout?: number) {
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: text }).first()).toBeVisible({ timeout });
}
