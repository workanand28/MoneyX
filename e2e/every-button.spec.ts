import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { signUp } from "./support/sign-up";

/** Buttons that end the session, delete data or open native pickers. */
const skip =
  /sign out|signing out|delete|remove|discard|leave|cancel group|take photo|choose photo|upload|install|share|turn on|enable|log ?out|download|pdf/i;

/** Clicks every visible, enabled button once and fails on any page error. */
async function clickEverything(page: Page, path: string) {
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    // WebKit reports prefetches cut short by this test's own reloads.
    if (/_rsc=.*access control checks/.test(error.message)) return;
    errors.push(`${path}: ${error.message}`);
  });
  page.on("dialog", (dialog) => void dialog.dismiss());
  await page.goto(path);
  await expect(page.locator("main h1").first()).toBeVisible();

  const clicked = new Set<string>();
  for (let round = 0; round < 2; round++) {
    const buttons = page.locator("main button:visible, main summary:visible");
    const count = await buttons.count();
    for (let i = 0; i < count; i++) {
      const button = buttons.nth(i);
      const name =
        // Clicks can remove buttons; never wait for one that is gone.
        (
          (await button
            .getAttribute("aria-label", { timeout: 1_000 })
            .catch(() => null)) ??
          (await button.innerText({ timeout: 1_000 }).catch(() => ""))
        ).trim();
      const key = `${name}#${i}`;
      if (!name || clicked.has(key) || skip.test(name)) continue;
      if (!(await button.isEnabled({ timeout: 1_000 }).catch(() => false)))
        continue;
      clicked.add(key);
      await button.click({ timeout: 1_500 }).catch(() => undefined);
      // A click may navigate; come back to keep testing this page.
      if (new URL(page.url()).pathname !== path.split("?")[0]) {
        await page.goto(path);
      }
    }
  }
  expect(errors).toEqual([]);
  return clicked.size;
}

test("every button on every screen works without errors", async ({ page }) => {
  test.setTimeout(300_000);
  await signUp(page, "Button Tester");

  // Some data so lists, charts and Wrapped have something to show.
  await page.goto("/bills");
  await page.getByRole("button", { name: "Add expense manually" }).click();
  const form = page.getByRole("region", { name: "Add expense" });
  await form.getByLabel("What was it for?").fill("Chai Point");
  await form.getByLabel("Amount (₹)").fill("180");
  await form.getByLabel("Category").selectOption({ label: "Dining" });
  await form.getByRole("button", { name: "Save expense" }).click();
  await expect(form.getByRole("status")).toContainText("added");
  // Saving refreshes the list; let that finish before moving on.
  await expect(
    page
      .getByRole("region", { name: "Saved bills" })
      .getByRole("heading", { name: "Chai Point" }),
  ).toBeVisible();

  let total = 0;
  for (const path of [
    "/home",
    "/bills",
    "/groups",
    "/goals",
    "/summary",
    "/wrapped",
  ]) {
    total += await clickEverything(page, path);
  }
  // A floor, so a page that silently renders no controls is noticed.
  expect(total).toBeGreaterThanOrEqual(8);
});

test("bottom navigation reaches every tab", async ({ page }) => {
  await signUp(page, "Nav Tester");
  const nav = page.getByRole("navigation", { name: "Primary navigation" });
  for (const [name, heading] of [
    ["Bills", "Bills"],
    ["Groups", "Groups"],
    ["Goals", "Goals and savings planner"],
    ["Summary", "Month-end summary"],
    ["Home", "MoneyX dashboard"],
  ] as const) {
    await nav.getByRole("link", { name }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: heading }),
    ).toBeVisible();
    await expect(nav.getByRole("link", { name })).toHaveAttribute(
      "aria-current",
      "page",
    );
  }
});

test("Wrapped tells the cycle's story", async ({ page }) => {
  await signUp(page, "Wrapped Fan");
  await page.goto("/bills");
  await page.getByRole("button", { name: "Add expense manually" }).click();
  const form = page.getByRole("region", { name: "Add expense" });
  await form.getByLabel("What was it for?").fill("Biryani House");
  await form.getByLabel("Amount (₹)").fill("450");
  await form.getByLabel("Category").selectOption({ label: "Dining" });
  await form.getByRole("button", { name: "Save expense" }).click();
  await expect(form.getByRole("status")).toContainText("added");

  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("link", { name: "Home" })
    .click();
  await page.getByRole("link", { name: /Your Wrapped so far/ }).click();
  await expect(page).toHaveURL(/\/wrapped/);
  const deck = page.getByRole("region", { name: "MoneyX Wrapped stories" });
  await expect(deck).toContainText("Your money persona");
  await expect(deck.getByRole("button", { name: "Previous" })).toBeDisabled();

  await deck.getByRole("button", { name: "Next" }).click();
  await expect(deck).toContainText("₹450");
  await page.keyboard.press("ArrowRight");
  await expect(deck).toContainText("had no spending");
  await deck.getByRole("button", { name: "Next" }).click();
  await expect(deck).toContainText("Biryani House");
  await deck.getByRole("button", { name: "Next" }).click();
  await expect(deck.getByText("/100")).toBeVisible();
  await expect(deck.getByRole("button", { name: "Next" })).toBeDisabled();
  await expect(
    deck.getByRole("button", { name: "Share my Wrapped" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Previous cycle" }).click();
  await expect(page).toHaveURL(/cycle=\d{4}-\d{2}/);
  await expect(deck).toContainText("A clean slate");
});
