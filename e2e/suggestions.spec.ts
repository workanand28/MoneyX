import { expect, test } from "./support/test";
import { signUp } from "./support/sign-up";

test("PS5 suggestions rank the FD ladder and explain the ineligible T-bill", async ({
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
  await expect(
    page.getByRole("heading", { name: "Goal planner · PS5" }),
  ).toBeVisible();

  const suggestions = page.getByRole("region", {
    name: "PS5 investment education",
  });
  // Folded away on the goal's card until asked for.
  await page.getByText("Where to keep this money").click();
  await expect(suggestions).toBeVisible();
  const cards = suggestions.getByRole("listitem");
  const fdLadder = cards.filter({ hasText: "FD ladder" });
  await expect(fdLadder).toContainText("Fixed deposit · #1");

  const tBill = cards.filter({ hasText: "182-day Treasury bill" });
  await expect(tBill).toContainText("Not eligible");
  // Six months is 181 to 184 days depending on today's date, so the T-bill
  // fails either its 182-day term or its minimum amount; both are explained.
  await expect(tBill).toContainText(
    /Needs at least 182 days|Needs ₹25,000; you'll have/,
  );

  const cardCount = await cards.count();
  for (let index = 0; index < cardCount; index += 1) {
    const card = cards.nth(index);
    await expect(card).toContainText("As of");
    await expect(card.getByRole("link", { name: /Source:/ })).toHaveAttribute(
      "href",
      /^https:\/\//,
    );
  }
});
