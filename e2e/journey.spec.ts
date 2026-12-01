import { randomUUID } from "node:crypto";
import { expect, newReadyPage, test } from "./support/test";
import { signUp } from "./support/sign-up";

/** Today in India, so everything belongs to the current cycle. */
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
}).format(new Date());

test("sign up, income, bill, split, PS5 goal, suggestions, summary and PDF in one run", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const suffix = randomUUID().slice(0, 6);
  const groupName = `Flat ${suffix}`;
  const merchant = `Journey Mart ${suffix}`;

  // Sign up and enter income.
  await signUp(page, `Asha ${suffix}`);

  // Add a bill.
  await page.goto("/bills");
  await page.getByRole("button", { name: "Add expense manually" }).click();
  const form = page.getByRole("region", { name: "Add expense" });
  await form.getByLabel("What was it for?").fill(merchant);
  await form.getByLabel("Amount (₹)").fill("900");
  await form.getByLabel("Category").selectOption({ label: "Groceries" });
  await form.getByRole("button", { name: "Save expense" }).click();
  await expect(form.getByRole("status")).toContainText("added");
  const saved = page.getByRole("region", { name: "Saved bills" });
  await expect(saved.getByRole("heading", { name: merchant })).toBeVisible();

  // Split it with a flatmate.
  await page.goto("/groups");
  await page.getByLabel("Group name").fill(groupName);
  await page.getByLabel("Type").selectOption("flat");
  await page.getByRole("button", { name: "Create group" }).click();
  const group = page.getByRole("listitem").filter({ hasText: groupName });
  await group.getByRole("button", { name: "Create invite" }).click();
  const invite = await group
    .getByLabel(`Invite link for ${groupName}`)
    .inputValue();
  const mateContext = await browser.newContext();
  try {
    const mate = await newReadyPage(mateContext);
    await signUp(mate, `Rohan ${suffix}`);
    await mate.goto(invite);
    await expect(mate.getByLabel("Invite link or token")).not.toBeEmpty();
    await mate.getByRole("button", { name: "Join group" }).click();
    await expect(
      mate.getByRole("listitem").filter({ hasText: groupName }),
    ).toBeVisible();
  } finally {
    await mateContext.close();
  }
  await page.reload();
  await group
    .getByText("Split bills and category rules", { exact: true })
    .click();
  const billSelect = group.getByLabel(/^Bill/);
  const option = billSelect.locator("option").filter({ hasText: merchant });
  await billSelect.selectOption((await option.getAttribute("value"))!);
  await group.getByLabel(/^Split mode/).selectOption("equal");
  await group.getByRole("button", { name: "Calculate and save split" }).click();
  await expect(group.getByRole("status")).toContainText("₹450");

  // Plan the PS5 and see what suits its date.
  await page.goto("/goals");
  await page.getByLabel("Goal name").fill("PS5");
  await page.getByLabel("Target amount (₹)").fill("69990");
  await page.getByLabel("Already saved (₹)").fill("0");
  await page.getByLabel("Months to target").fill("6");
  await page.getByRole("button", { name: "Create goal and plan" }).click();
  await expect(
    page.getByRole("heading", { name: "Goal planner · PS5" }),
  ).toBeVisible();
  const goals = await (await page.request.get("/api/goals")).json();
  const { id } = goals.data.goals?.[0] ?? goals.data[0];
  const suggestions = await (
    await page.request.get(`/api/goals/${id}/instruments`)
  ).json();
  expect(suggestions.data.eligible[0].id).toBe("sbi-fd-ladder");

  // The Bills list, dashboard, summary and PDF agree on the ₹450 share.
  await page.goto("/bills");
  await expect(saved.getByText(/^True Spend/)).toHaveText(/₹450$/);
  for (const path of ["/home", "/summary"]) {
    await page.goto(path);
    await expect(
      page
        .getByRole("region", { name: "True Spend" })
        .getByText("₹450", { exact: true }),
    ).toBeVisible();
  }
  await expect(page.getByText(`Rohan ${suffix}`)).toBeVisible();
  const pdf = await page.request.get(
    `/api/summary/pdf?cycle=${today.slice(0, 7)}`,
  );
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  expect((await download).suggestedFilename()).toMatch(
    /^moneyx-summary-\d{4}-\d{2}\.pdf$/,
  );
});
