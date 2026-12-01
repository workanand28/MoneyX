import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { appUrl } from "./app-url";
import { createClerkUserId, createSessionCookies } from "./clerk-session";

/** Signs the browser in as a new Clerk user, who has not been onboarded. */
export async function signIn(page: Page, name = "MoneyX E2E") {
  const clerkUserId = createClerkUserId({
    name,
    email: `moneyx-${randomUUID()}@example.com`,
  });
  await page.context().addCookies(createSessionCookies(clerkUserId, appUrl));
}

export async function completeOnboarding(page: Page) {
  await page.getByLabel("Monthly income (₹)").fill("5000");
  await page.getByLabel("Cycle day (1–31)").fill("1");
  await page.getByRole("button", { name: "Continue" }).click();
}

/** Creates an account, completes onboarding, and lands on Home. */
export async function signUp(page: Page, name = "MoneyX E2E") {
  await signIn(page, name);
  await page.goto("/home");
  await expect(page).toHaveURL(/\/onboarding$/);
  await completeOnboarding(page);
  await expect(page).toHaveURL(/\/home$/);
}
