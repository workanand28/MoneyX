import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { signUp } from "./support/sign-up";

const receipt = fileURLToPath(
  new URL("../src/lib/ocr/fixtures/kirana.png", import.meta.url),
);

/** Today in India, so the bill belongs to the current cycle. */
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
}).format(new Date());

async function waitForOfflineCopy(page: Page, path: string) {
  await expect
    .poll(
      () =>
        page.evaluate(
          async (url) =>
            (await caches.match(url, { cacheName: "moneyx-pages" })) !==
            undefined,
          path,
        ),
      { timeout: 30_000 },
    )
    .toBe(true);
}

async function openOffline(page: Page, path: string, heading: string) {
  // Hydration's history updates can abort a navigation, so retry it.
  await expect(async () => {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible({
      timeout: 2_000,
    });
  }).toPass({ timeout: 20_000 });
}

async function listBills(page: Page, merchant: string) {
  const response = await page.request.get("/api/bills?limit=100");
  const { data } = await response.json();
  return data.bills.filter(
    (bill: { merchant: string }) => bill.merchant === merchant,
  ) as { id: string; totalPaise: string }[];
}

test("a bill added in airplane mode appears once, in the list and the summary", async ({
  page,
  context,
}) => {
  test.setTimeout(150_000);
  const merchant = `Offline Kirana ${randomUUID().slice(0, 8)}`;
  await signUp(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  // Bills was never opened: the app keeps a copy of it by itself.
  await waitForOfflineCopy(page, "/bills");

  await context.setOffline(true);
  await openOffline(page, "/bills", "Bills");
  const photoInput = page.getByLabel("Capture or choose a bill photo");
  await expect(photoInput).toBeEnabled();
  await photoInput.setInputFiles(receipt);
  const review = page.getByRole("region", { name: "Review bill" });
  await expect(review).toBeVisible({ timeout: 60_000 });
  await review.getByLabel("Merchant").fill(merchant);
  await review.getByLabel("Bill date").fill(today);
  await review.getByRole("button", { name: "Save bill" }).click();
  await expect(review.getByText(/Bill saved offline/)).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Saved offline" }),
  ).toBeDisabled();
  const pending = page.getByRole("region", { name: "Offline changes" });
  await expect(pending.getByText(merchant)).toBeVisible();
  // Closing and reopening the app in airplane mode keeps it.
  await openOffline(page, "/bills", "Bills");
  await expect(pending.getByText(merchant)).toBeVisible();

  await context.setOffline(false);
  const saved = page.getByRole("region", { name: "Saved bills" });
  await expect(saved.getByText(merchant)).toHaveCount(1, { timeout: 20_000 });
  await expect(pending.getByText("Waiting to sync")).toHaveCount(0);
  const bills = await listBills(page, merchant);
  expect(bills).toHaveLength(1);

  // Its photo is kept on this device under the ID the server gave it.
  expect(
    await page.evaluate(
      (billId) =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open("moneyx-local");
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const request = open.result
              .transaction("billPhotos")
              .objectStore("billPhotos")
              .get(billId);
            request.onsuccess = () => resolve(request.result !== undefined);
          };
        }),
      bills[0]!.id,
    ),
  ).toBe(true);

  // Reopening the app does not send it again.
  await page.reload();
  await expect(saved.getByText(merchant)).toHaveCount(1);
  expect(await listBills(page, merchant)).toHaveLength(1);

  // The Bills list and the summary agree, to the paisa.
  const total = await saved.getByText(/^True Spend/).innerText();
  const amount = total.replace("True Spend", "").trim();
  await page.goto("/summary");
  const spend = page.getByRole("region", { name: "True Spend" });
  await expect(spend.getByText(amount, { exact: true })).toBeVisible();
  await expect(page.getByText(merchant)).toHaveCount(1);
  const summary = await (await page.request.get("/api/summary")).json();
  expect(summary.data.spendPaise).toBe(bills[0]!.totalPaise);

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  expect((await download).suggestedFilename()).toBe(
    `moneyx-summary-${summary.data.cycleKey}.pdf`,
  );
});

test("a goal contribution made offline is added to the goal once", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await signUp(page);
  const created = await page.request.post("/api/goals", {
    data: {
      clientId: randomUUID(),
      name: "PS5",
      targetPaise: "6999000",
      alreadySavedPaise: "0",
      priority: 1,
      targetMonths: 6,
    },
  });
  const { id } = (await created.json()).data;
  await page.goto("/goals");

  await context.setOffline(true);
  await page.getByLabel("Contribution amount in rupees").fill("3000");
  await page.getByRole("button", { name: "Log savings" }).click();
  await expect(page.getByText(/saved offline/i)).toBeVisible();
  // The card counts it straight away and says it is still to sync.
  const card = page.getByRole("listitem").filter({
    has: page.getByRole("heading", { name: "PS5", exact: true }),
  });
  await expect(card.getByText("₹3,000 saved of ₹69,990")).toBeVisible();
  await expect(card.getByText("₹3,000 waiting to sync")).toBeVisible();

  await context.setOffline(false);
  await expect
    .poll(async () => {
      const goal = await (await page.request.get(`/api/goals/${id}`)).json();
      return goal.data.alreadySavedPaise;
    })
    .toBe("300000");
  await expect(card.getByText("₹3,000 waiting to sync")).toBeHidden();
  await expect(card.getByText("₹3,000 saved of ₹69,990")).toBeVisible();
  await page.reload();
  const summary = await (await page.request.get("/api/summary")).json();
  expect(summary.data.contributedPaise).toBe("300000");
});

test("the dashboard shows the category breakdown, goal ring, days left and safe daily spend", async ({
  page,
}) => {
  await signUp(page);
  const { data } = await (await page.request.get("/api/summary")).json();
  await page.request.post("/api/bills", {
    data: {
      clientId: randomUUID(),
      merchant: "Dashboard Cafe",
      billDate: today,
      source: "photo",
      totalPaise: "50000",
      ocrConfidence: 90,
      items: [
        {
          name: "Lunch",
          qty: 1,
          unitPricePaise: "50000",
          amountPaise: "50000",
          categoryId: null,
        },
      ],
      charges: [],
    },
  });
  await page.goto("/home");
  const spend = page.getByRole("region", { name: "True Spend" });
  await expect(spend.getByText("₹500", { exact: true })).toBeVisible();
  await expect(spend.getByText("Days left in cycle")).toBeVisible();
  await expect(
    spend.getByText(
      `${data.daysLeftInCycle} ${data.daysLeftInCycle === 1 ? "day" : "days"}`,
      { exact: true },
    ),
  ).toBeVisible();
  await expect(spend.getByText("Safe to spend per day")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Spend by category" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Turn on reminders/ }),
  ).toBeVisible();

  await page.goto("/summary");
  await page.getByRole("link", { name: "Previous cycle" }).click();
  await expect(page).toHaveURL(/\/summary\?cycle=\d{4}-\d{2}$/);
  await expect(spend.getByText("₹0", { exact: true }).first()).toBeVisible();
  await page.getByRole("link", { name: "Next cycle" }).click();
  await expect(spend.getByText("₹500", { exact: true })).toBeVisible();
});
