import { randomUUID } from "node:crypto";
import { expect, test } from "./support/test";
import { signUp } from "./support/sign-up";

test("a goal starts from an idea, logs savings in a tap, and celebrates", async ({
  page,
}) => {
  await signUp(page);
  await page.goto("/goals");

  // An idea fills the name and deadline; the amount shows its monthly cost.
  await page
    .getByRole("group", { name: "Goal ideas" })
    .getByRole("button", { name: "Trip" })
    .click();
  await expect(page.getByLabel("Goal name")).toHaveValue("Trip");
  await expect(page.getByLabel("Months to target")).toHaveValue("4");
  await expect(page.getByLabel("Target amount (₹)")).toBeFocused();
  await page.getByLabel("Target amount (₹)").fill("1000");
  await expect(page.getByText("That's ₹250 a month")).toBeVisible();
  await expect(page.getByText(/It fits: your savings budget/)).toBeVisible();
  // Rarely needed settings wait under More options.
  await expect(page.getByLabel("Priority")).toBeHidden();
  await page.getByRole("button", { name: "Create goal and plan" }).click();

  const card = page.getByRole("listitem").filter({
    has: page.getByRole("heading", { name: "Trip", exact: true }),
  });
  await expect(card.getByText("Left to save")).toBeVisible();
  await expect(card.getByText("₹250 a month")).toBeVisible();

  await card.getByRole("button", { name: "Add ₹500 to Trip" }).click();
  await expect(page.getByText("₹500 added to Trip.")).toBeVisible();
  await expect(card.getByText("₹500 saved of ₹1,000")).toBeVisible();

  // A mistaken tap can be taken back.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("₹500 taken off Trip.")).toBeVisible();
  await expect(card.getByText("₹0 saved of ₹1,000")).toBeVisible();

  await card.getByRole("button", { name: "Add ₹500 to Trip" }).click();
  await expect(card.getByText("₹500 saved of ₹1,000")).toBeVisible();
  // Only what is left can be added: the last ₹500 finishes the goal.
  await expect(
    card.getByRole("button", { name: "Add ₹1,000 to Trip" }),
  ).toHaveCount(0);
  await card.getByRole("button", { name: "Add ₹500 to Trip" }).click();
  await expect(card.getByText("You reached your Trip goal!")).toBeVisible();
  await expect(card.getByText("Goal funded")).toBeVisible();
  await expect(
    card.getByRole("group", { name: "Quick add to Trip" }),
  ).toHaveCount(0);

  await card.getByText("Savings history").click();
  await expect(
    card
      .getByRole("list", { name: "Savings logged for Trip" })
      .getByRole("listitem"),
  ).toHaveCount(2);
});

test("savings tips come from repeat purchases", async ({ page }) => {
  await signUp(page);
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
  }).format(new Date());
  for (let index = 0; index < 2; index += 1) {
    const bill = await page.request.post("/api/bills", {
      data: {
        clientId: randomUUID(),
        merchant: "Campa",
        billDate: today,
        source: "manual",
        totalPaise: "4000",
        ocrConfidence: null,
        items: [
          {
            name: "Campa",
            qty: 1,
            unitPricePaise: "4000",
            amountPaise: "4000",
            categoryId: null,
          },
        ],
        charges: [],
        // The same shop, day and total twice is otherwise held as a duplicate.
        confirmDuplicate: true,
      },
    });
    expect(bill.ok()).toBe(true);
  }
  const goal = await page.request.post("/api/goals", {
    data: {
      clientId: randomUUID(),
      name: "PS5",
      targetPaise: "6999000",
      alreadySavedPaise: "0",
      priority: 1,
      targetMonths: 6,
    },
  });
  expect(goal.ok()).toBe(true);

  await page.goto("/goals");
  const tips = page.getByRole("list", { name: "Ways to reach PS5 sooner" });
  await expect(tips.getByText("Skip 1 Campa a month")).toBeVisible();
  await expect(tips).toContainText("Saves about ₹40 a month.");
  await expect(tips).toContainText(/PS5 about \d+ (days?|weeks|months) sooner/);

  // A tip for something that cannot be cut can be hidden, and brought back.
  await tips.getByRole("button", { name: "Hide the tip about Campa" }).click();
  await expect(page.getByText("Skip 1 Campa a month")).toBeHidden();
  await page.reload();
  await expect(page.getByText("Skip 1 Campa a month")).toBeHidden();
  await page.getByRole("button", { name: "Show 1 hidden tip" }).click();
  await expect(tips.getByText("Skip 1 Campa a month")).toBeVisible();
});
