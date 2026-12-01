import { fileURLToPath } from "node:url";
import { expect, test } from "./support/test";
import { signUp } from "./support/sign-up";

const receipt = fileURLToPath(
  new URL("../src/lib/ocr/fixtures/kirana.png", import.meta.url),
);

test("an expense is added by hand, online and offline, and reaches the summary", async ({
  page,
  context,
}) => {
  await signUp(page);
  await page.goto("/bills");
  // With no bills there is nothing to search, so no field to mistake for entry.
  await expect(page.getByLabel("Search saved bills")).toHaveCount(0);

  await page.getByRole("button", { name: "Add expense manually" }).click();
  const form = page.getByRole("region", { name: "Add expense" });
  const save = form.getByRole("button", { name: "Save expense" });
  await form.getByLabel("What was it for?").fill("Cold drink");
  await form.getByLabel("Amount (₹)").fill("0");
  await save.click();
  await expect(form.getByRole("alert")).toHaveText("Enter an amount above ₹0.");
  await form.getByLabel("Amount (₹)").fill("40.50");
  await form.getByLabel("Category").selectOption({ label: "Groceries" });
  await save.click();
  await expect(form.getByRole("status")).toHaveText(
    "Cold drink · ₹40.50 added.",
  );

  const saved = page.getByRole("region", { name: "Saved bills" });
  await expect(
    saved.getByRole("heading", { name: "Cold drink" }),
  ).toBeVisible();
  await expect(saved.getByText("Groceries").last()).toBeVisible();

  // The same expense again asks first.
  await form.getByLabel("What was it for?").fill("Cold drink");
  await form.getByLabel("Amount (₹)").fill("40.50");
  await save.click();
  await form.getByRole("button", { name: "Add anyway" }).click();
  await expect(saved.getByRole("heading", { name: "Cold drink" })).toHaveCount(
    2,
  );

  await context.setOffline(true);
  await form.getByLabel("What was it for?").fill("Auto fare");
  await form.getByLabel("Amount (₹)").fill("60");
  await save.click();
  await expect(form.getByRole("status")).toContainText("saved offline");
  await context.setOffline(false);
  // A page that reloads while reconnecting recovers within its retries.
  await expect(saved.getByRole("heading", { name: "Auto fare" })).toHaveCount(
    1,
    { timeout: 10_000 },
  );

  const summary = await (await page.request.get("/api/summary")).json();
  expect(summary.data.spendPaise).toBe("14100");

  // A hand-entered bill can be edited like any other.
  await saved.getByRole("button", { name: "Edit Auto fare" }).click();
  const editor = saved.getByRole("region", { name: "Edit bill" });
  await editor.getByLabel("Merchant").fill("Auto fare home");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(
    saved.getByRole("heading", { name: "Auto fare home" }),
  ).toBeVisible();
});

test("a captured bill whose photo missed something can still be saved", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page);
  await page.goto("/bills");
  const photoInput = page.getByLabel("Capture or choose a bill photo");
  await expect(photoInput).toBeEnabled();
  await photoInput.setInputFiles(receipt);
  const review = page.getByRole("region", { name: "Review bill" });
  await expect(review).toBeVisible({ timeout: 60_000 });
  await review.getByLabel("Merchant").fill("Half-read Mart");
  await review.getByLabel("Bill date").fill("2026-11-28");
  const save = review.getByRole("button", { name: "Save bill" });
  const total = review.getByLabel("Bill total (₹)");
  const read = Number(await total.inputValue());

  await total.fill((read - 50).toFixed(2));
  await review.getByRole("button", { name: "Add ₹50 as a discount" }).click();
  await expect(save).toBeEnabled();

  await total.fill((read + 737).toFixed(2));
  await expect(save).toBeDisabled();
  await review.getByRole("button", { name: /^Use ₹.* as the total$/ }).click();
  await expect(save).toBeEnabled();

  await total.fill((read - 50 + 787).toFixed(2));
  await review.getByRole("button", { name: "Add ₹787 as an item" }).click();
  await save.click();
  const saved = page.getByRole("region", { name: "Saved bills" });
  await expect(saved.getByText("Half-read Mart")).toBeVisible();
  await expect(saved.getByText("Unread item")).toBeVisible();
});
