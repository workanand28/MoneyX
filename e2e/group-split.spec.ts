import { randomUUID } from "node:crypto";
import { expect, newReadyPage, test } from "./support/test";
import { completeOnboarding, signIn, signUp } from "./support/sign-up";

test("two group members split a bill and confirm UPI settlement", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const suffix = randomUUID();
  const aliceName = `Alice ${suffix.slice(0, 6)}`;
  const bobName = `Bob ${suffix.slice(0, 6)}`;
  const groupName = `Dinner ${suffix.slice(0, 8)}`;

  try {
    const [alice, bob] = await Promise.all([
      newReadyPage(contextA),
      newReadyPage(contextB),
    ]);
    await Promise.all([signUp(alice, aliceName), signUp(bob, bobName)]);

    await alice.goto("/groups");
    await alice.getByLabel("Group name").fill(groupName);
    await alice.getByLabel("Type").selectOption("friends");
    await alice.getByRole("button", { name: "Create group" }).click();
    const aliceGroup = alice
      .getByRole("listitem")
      .filter({ hasText: groupName });
    await expect(aliceGroup).toBeVisible();
    await aliceGroup.getByRole("button", { name: "Create invite" }).click();
    const inviteLink = await aliceGroup
      .getByLabel(`Invite link for ${groupName}`)
      .inputValue();

    await bob.goto(inviteLink);
    await expect(bob.getByLabel("Invite link or token")).not.toBeEmpty();
    await bob.getByRole("button", { name: "Join group" }).click();
    const bobGroup = bob.getByRole("listitem").filter({ hasText: groupName });
    await expect(bobGroup).toBeVisible();

    await alice.goto("/groups");
    const categorySelect = alice.getByLabel(/^Category/);
    const alcoholId = await categorySelect
      .locator("option")
      .filter({ hasText: "Alcohol" })
      .getAttribute("value");
    expect(alcoholId).toBeTruthy();

    await alice
      .getByLabel("Your UPI ID")
      .fill(`alice${suffix.slice(0, 4)}@upi`);
    await alice.getByRole("button", { name: "Save UPI ID" }).click();
    await expect(alice.getByRole("status")).toContainText("UPI ID saved");

    const billDate = new Date().toISOString().slice(0, 10);
    const billResponse = await contextA.request.post("/api/bills", {
      data: {
        clientId: randomUUID(),
        merchant: `MoneyX Test Restaurant ${suffix.slice(0, 8)}`,
        billDate,
        source: "photo",
        totalPaise: "16500",
        ocrConfidence: 99,
        items: [
          {
            name: "Dinner",
            qty: 1,
            unitPricePaise: "9000",
            amountPaise: "9000",
            categoryId: null,
          },
          {
            name: "Beer",
            qty: 1,
            unitPricePaise: "3000",
            amountPaise: "3000",
            categoryId: alcoholId,
          },
          {
            name: "Dessert",
            qty: 1,
            unitPricePaise: "3000",
            amountPaise: "3000",
            categoryId: null,
          },
        ],
        charges: [{ kind: "cgst", amountPaise: "1500" }],
      },
    });
    expect(billResponse.status()).toBe(201);
    const { data: bill } = await billResponse.json();

    await alice.goto("/groups");
    const splitGroup = alice
      .getByRole("listitem")
      .filter({ hasText: groupName });
    await splitGroup
      .getByText("Split bills and category rules", { exact: true })
      .click();
    await splitGroup.getByLabel(/^Category/).selectOption({ label: "Alcohol" });
    // The select, not the "Members of …" list beside it.
    await splitGroup
      .getByRole("combobox", { name: /^Member/ })
      .selectOption({ label: bobName });
    await splitGroup.getByLabel(/^Rule/).selectOption("exclude");
    await splitGroup
      .getByRole("button", { name: "Add or update rule" })
      .click();
    await splitGroup
      .getByRole("button", { name: "Save category rules" })
      .click();
    await expect(splitGroup.getByRole("status")).toContainText(
      "Category rules saved",
    );

    await splitGroup.getByLabel(/^Bill/).selectOption(bill.id);
    await splitGroup.getByLabel(/^Split mode/).selectOption("by_item");
    await splitGroup
      .getByRole("group", { name: "Dinner" })
      .getByLabel(aliceName)
      .check();
    await splitGroup
      .getByRole("group", { name: "Dinner" })
      .getByLabel(bobName)
      .check();
    await splitGroup
      .getByRole("group", { name: "Beer" })
      .getByLabel(aliceName)
      .check();
    await splitGroup
      .getByRole("group", { name: "Dessert" })
      .getByLabel(aliceName)
      .check();
    await splitGroup
      .getByRole("group", { name: "Dessert" })
      .getByLabel(bobName)
      .check();
    await splitGroup
      .getByRole("button", { name: "Calculate and save split" })
      .click();
    await expect(splitGroup.getByRole("status")).toContainText(
      `${aliceName}: ₹99`,
    );
    await expect(splitGroup.getByRole("status")).toContainText(
      `${bobName}: ₹66`,
    );

    await bob.goto("/groups");
    const bobDinnerGroup = bob.getByRole("listitem").filter({
      hasText: groupName,
    });
    await bobDinnerGroup.getByText("Balances and settle up").click();
    await expect(bobDinnerGroup.getByText("owes ₹66")).toBeVisible();
    await bobDinnerGroup
      .getByRole("button", { name: "Create UPI payment link" })
      .click();
    // Bob can withdraw the payment, and Alice can then undo the split.
    await bobDinnerGroup
      .getByRole("button", { name: "Cancel payment" })
      .click();
    await expect(bobDinnerGroup.getByRole("status")).toContainText(
      "Payment cancelled",
    );
    await splitGroup.getByRole("button", { name: "Remove split" }).click();
    await expect(splitGroup.getByRole("status")).toContainText("Split removed");
    await splitGroup
      .getByRole("button", { name: "Calculate and save split" })
      .click();
    await expect(splitGroup.getByRole("status")).toContainText(
      "Bill split saved",
    );
    await bob.reload();
    await bobDinnerGroup.getByText("Balances and settle up").click();
    await bobDinnerGroup
      .getByRole("button", { name: "Create UPI payment link" })
      .click();
    const paymentLink = bobDinnerGroup.getByRole("link", {
      name: "Open UPI payment",
    });
    await expect(paymentLink).toBeVisible();
    const href = await paymentLink.getAttribute("href");
    if (!href) throw new Error("Payment link was missing its UPI URL.");
    const paymentUrl = new URL(href);
    expect(paymentUrl.searchParams.get("am")).toBe("66.00");
    expect(paymentUrl.searchParams.get("pn")).toBe(aliceName);
    await bobDinnerGroup
      .getByRole("button", { name: "Confirm I sent payment" })
      .click();
    await expect(bobDinnerGroup.getByText("Sender: confirmed")).toBeVisible();

    await alice.reload();
    const aliceDinnerGroup = alice.getByRole("listitem").filter({
      hasText: groupName,
    });
    await aliceDinnerGroup.getByText("Balances and settle up").click();
    await aliceDinnerGroup
      .getByRole("button", { name: "Confirm I received payment" })
      .click();
    await expect(
      aliceDinnerGroup.getByText("Everyone is settled up."),
    ).toBeVisible();

    await bob.reload();
    await bobDinnerGroup.getByText("Balances and settle up").click();
    await expect(
      bobDinnerGroup.getByText("Everyone is settled up."),
    ).toBeVisible();
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("a new user who opens an invite link returns to it after signing up", async ({
  page,
}) => {
  await page.goto("/groups/join?token=invite-token");
  await expect(page).toHaveURL(
    /\/sign-in\?redirect_url=%2Fgroups%2Fjoin%3Ftoken%3Dinvite-token$/,
  );
  // Where Clerk sends a new account, which the sign-in page decides.
  await signIn(page, "MoneyX Invitee");
  await page.goto("/onboarding?next=%2Fgroups%2Fjoin%3Ftoken%3Dinvite-token");
  await completeOnboarding(page);
  await expect(page).toHaveURL(/\/groups\/join\?token=invite-token$/);
  await expect(page.getByLabel("Invite link or token")).toHaveValue(
    "invite-token",
  );
});

test("an unsplit bill counts toward True Spend, and a stale session only signs out", async ({
  page,
  context,
}) => {
  await signUp(page);

  const response = await context.request.post("/api/bills", {
    data: {
      clientId: randomUUID(),
      merchant: "Solo Cafe",
      billDate: new Date().toISOString().slice(0, 10),
      source: "photo",
      totalPaise: "12345",
      ocrConfidence: 90,
      items: [
        {
          name: "Lunch",
          qty: 1,
          unitPricePaise: "12345",
          amountPaise: "12345",
          categoryId: null,
        },
      ],
      charges: [],
    },
  });
  expect(response.status()).toBe(201);
  await page.goto("/summary");
  await expect(page.getByText("₹123.45").first()).toBeVisible();

  const cookies = await context.cookies();
  await context.addCookies(
    cookies
      .filter(({ name }) => name === "__session")
      .map((cookie) => ({ ...cookie, value: `${cookie.value}tampered` })),
  );
  expect((await context.request.get("/api/goals")).status()).toBe(401);
});
