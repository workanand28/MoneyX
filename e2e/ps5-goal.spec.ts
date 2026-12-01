import { expect, test } from "./support/test";
import { signUp } from "./support/sign-up";

test("the PS5 plan matches the documented numbers and tracks contributions", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page);

  await page.goto("/goals");
  await page.getByLabel("Goal name").fill("PS5");
  await page.getByLabel("Target amount (₹)").fill("69990");
  await page.getByLabel("Already saved (₹)").fill("0");
  await page.getByLabel("Months to target").fill("6");
  await page.getByRole("button", { name: "Create goal and plan" }).click();

  const planner = page.getByRole("heading", {
    name: "Goal planner · PS5",
  });
  await expect(planner).toBeVisible();
  const progressRing = page.getByRole("img", { name: "PS5: 0.0% saved" });
  await expect(progressRing).toBeVisible();
  await expect(progressRing.locator("circle").nth(1)).toHaveAttribute(
    "stroke-dasharray",
    "0 100",
  );
  await expect(
    page.getByText("Save ₹11,665 per month for 6 months."),
  ).toBeVisible();
  await expect(
    page.getByText(/not reachable from pocket money alone/),
  ).toBeVisible();

  const hybridOption = page
    .getByRole("listitem")
    .filter({ hasText: "Hybrid: pocket money + extra income" });
  await expect(hybridOption).toContainText("10 months");
  await hybridOption.getByRole("button", { name: "Pick this plan" }).click();
  await expect(page.getByRole("status")).toContainText("Hybrid");
  await expect(page.getByText(/Plan: Hybrid.*10 months/)).toBeVisible();

  await page.getByLabel("Contribution amount in rupees").fill("3000");
  await page.getByRole("button", { name: "Log savings" }).click();
  await expect(page.getByText("₹3,000 saved of ₹69,990")).toBeVisible();
  const updatedProgressRing = page.getByRole("img", {
    name: "PS5: 4.3% saved",
  });
  await expect(updatedProgressRing).toBeVisible();
  await expect(updatedProgressRing.locator("circle").nth(1)).toHaveAttribute(
    "stroke-dasharray",
    "4.28 100",
  );
});
