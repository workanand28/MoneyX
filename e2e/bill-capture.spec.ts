import { fileURLToPath } from "node:url";
import { expect, test } from "./support/test";
import { signUp } from "./support/sign-up";

const receipt = fileURLToPath(
  new URL("../src/lib/ocr/fixtures/kirana.png", import.meta.url),
);

test("a captured bill is reviewed, corrected, saved, edited and deleted", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page);
  await page.goto("/bills");

  const review = page.getByRole("region", { name: "Review bill" });
  const photoInput = page.getByLabel("Capture or choose a bill photo");
  await expect(photoInput).toBeEnabled();
  await photoInput.setInputFiles(receipt);
  await expect(page.getByAltText("Resized bill preview")).toBeVisible();
  await expect(review).toBeVisible({ timeout: 60_000 });

  // The review table scrolls inside its card; the page itself never overflows.
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= screen.width,
    ),
  ).toBe(true);
  const names = review.getByLabel(/^Item \d+ name$/);
  await names.first().fill("Corrected item");
  await review.getByLabel("Merchant").fill("E2E Kirana");
  await review.getByLabel("Bill date").fill("2026-11-28");

  // Add a misread charge, see the mismatch, then remove it again.
  const chargeCount = await review.getByLabel(/^Charge \d+ amount$/).count();
  await review.getByRole("button", { name: "Add charge" }).click();
  await review.getByLabel(`Charge ${chargeCount + 1} amount`).fill("5000");
  await expect(
    review.getByRole("button", { name: "Save bill" }),
  ).toBeDisabled();
  await review
    .getByRole("button", { name: `Delete charge ${chargeCount + 1}` })
    .click();

  await page.context().setOffline(true);
  await review.getByRole("button", { name: "Save bill" }).click();
  await expect(review.getByText(/Bill saved offline/)).toBeVisible();
  await page.context().setOffline(false);

  const saved = page.getByRole("region", { name: "Saved bills" });
  // A page that reloads while reconnecting recovers within its retries.
  await expect(saved.getByText("E2E Kirana")).toBeVisible({ timeout: 10_000 });
  await expect(saved.getByText("Corrected item")).toBeVisible();
  const syncedBills = await (
    await page.request.get("/api/bills?cycle=2026-11&limit=100")
  ).json();
  expect(
    syncedBills.data.bills.filter(
      (bill: { merchant: string }) => bill.merchant === "E2E Kirana",
    ),
  ).toHaveLength(1);

  await saved.getByRole("button", { name: "Edit E2E Kirana" }).click();
  const editor = saved.getByRole("region", { name: "Edit bill" });
  await editor.getByLabel("Merchant").fill("E2E Kirana Renamed");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(saved.getByText("E2E Kirana Renamed")).toBeVisible();

  page.on("dialog", (dialog) => void dialog.accept());
  await saved
    .getByRole("button", { name: "Delete E2E Kirana Renamed" })
    .click();
  await expect(saved.getByText(/No bills saved yet/)).toBeVisible();
});

test("losing the session sends the user to sign in", async ({ page }) => {
  await signUp(page);
  await page.context().clearCookies();
  await page.goto("/home");
  await expect(page).toHaveURL(/\/sign-in\?redirect_url=%2Fhome/);
  expect((await page.request.get("/api/me")).status()).toBe(401);
});

test("the API lists, filters and pages bills and reports goal details", async ({
  page,
}) => {
  await signUp(page);
  const { request } = page.context();
  const me = await (await request.get("/api/me")).json();
  expect(me.data.profile).toEqual({
    monthlyIncomePaise: "500000",
    cycleDay: 1,
    upiVpa: null,
  });

  for (const [day, merchant] of [
    ["2026-10-31", "October"],
    ["2026-11-01", "First"],
    ["2026-11-30", "Second"],
  ]) {
    const created = await request.post("/api/bills", {
      data: {
        clientId: crypto.randomUUID(),
        merchant,
        billDate: day,
        source: "photo",
        totalPaise: "1000",
        ocrConfidence: 90,
        items: [
          {
            name: "Thing",
            qty: 1,
            unitPricePaise: "1000",
            amountPaise: "1000",
            categoryId: null,
          },
        ],
        charges: [],
      },
    });
    expect(created.status()).toBe(201);
  }
  const first = await (
    await request.get("/api/bills?cycle=2026-11&limit=1")
  ).json();
  expect(first.data.bills[0].merchant).toBe("Second");
  const second = await (
    await request.get(
      `/api/bills?cycle=2026-11&limit=1&cursor=${first.data.nextCursor}`,
    )
  ).json();
  expect(second.data.bills[0].merchant).toBe("First");
  expect(second.data.nextCursor).toBeNull();
  const dining = await request.get("/api/bills?category=dining");
  expect((await dining.json()).data.bills).toEqual([]);
  expect((await request.get("/api/bills?cycle=nope")).status()).toBe(422);

  const goal = await request.post("/api/goals", {
    data: {
      clientId: crypto.randomUUID(),
      name: "PS5",
      targetPaise: "6999000",
      alreadySavedPaise: "0",
      priority: 1,
      targetMonths: 6,
    },
  });
  const { id } = (await goal.json()).data;
  const detail = await (await request.get(`/api/goals/${id}`)).json();
  expect(detail.data).toMatchObject({
    monthlyRequiredPaise: "1166500",
    status: "on_track",
  });

  // ₹2,500 while saving ₹3,000 a month delays the goal by 25 days.
  const afford = await request.post("/api/afford-check", {
    data: { pricePaise: "250000" },
  });
  expect((await afford.json()).data.goals).toEqual([
    { goalId: id, name: "PS5", funded: false, delayDays: "25" },
  ]);

  const suggestions = (
    await (await request.get(`/api/goals/${id}/instruments`)).json()
  ).data;
  expect(suggestions.eligible[0].id).toBe("sbi-fd-ladder");
  expect(
    suggestions.ineligible.map(({ id: rateId }: { id: string }) => rateId),
  ).toEqual(
    expect.arrayContaining([
      "rbi-tbill-182",
      "corporate-bond-obpp",
      "sbi-rd-one-year",
      "rbi-floating-rate-savings-bond",
    ]),
  );
});
