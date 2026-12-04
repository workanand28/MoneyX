import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { signUp } from "./support/sign-up";

const publicPages = ["/", "/sign-in", "/sign-up", "/offline", "/no-such-page"];
const privatePages = [
  "/home",
  "/bills",
  "/groups",
  "/goals",
  "/summary",
  "/wrapped",
];

async function expectAccessible(page: Page, path: string) {
  // Scan the settled page: while the opening splash fades out and sections
  // fade in, text is part-transparent and axe measures it mid-blend.
  await expect(page.locator(".app-splash")).toHaveCount(0);
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.playState !== "running" ||
          animation.effect?.getComputedTiming().iterations === Infinity,
      ),
  );
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations
    .filter(({ impact }) => impact === "serious" || impact === "critical")
    .map(({ id, nodes }) => ({
      id,
      targets: nodes.map(({ target, failureSummary }) => [
        target.join(" "),
        failureSummary?.split("\n")[1]?.trim(),
      ]),
    }));
  expect(serious, path).toEqual([]);
}

async function useTheme(page: Page, theme: "light" | "dark") {
  await page.addInitScript((value) => {
    localStorage.setItem("theme", value);
  }, theme);
}

/** One of everything, so no section is checked only while empty. */
async function addData(page: Page) {
  const { request } = page;
  const group = await request.post("/api/groups", {
    data: { clientId: randomUUID(), name: "Flat", type: "flat" },
  });
  expect(group.ok()).toBe(true);
  for (const merchant of ["Cafe Mocha", "Fresh Mart"]) {
    const bill = await request.post("/api/bills", {
      data: {
        clientId: randomUUID(),
        merchant,
        billDate: new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Kolkata",
        }).format(new Date()),
        source: "manual",
        totalPaise: "45000",
        ocrConfidence: null,
        items: [
          {
            name: merchant,
            qty: 1,
            unitPricePaise: "45000",
            amountPaise: "45000",
            categoryId: null,
          },
        ],
        charges: [],
      },
    });
    expect(bill.ok()).toBe(true);
  }
  await request.post("/api/goals", {
    data: {
      clientId: randomUUID(),
      name: "PS5",
      targetPaise: "6999000",
      alreadySavedPaise: "0",
      priority: 1,
      targetMonths: 6,
    },
  });
  await request.post("/api/income", {
    data: {
      clientId: randomUUID(),
      description: "Tuition",
      amountPaise: "100000",
    },
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`public pages have no serious accessibility problems (${theme})`, async ({
    page,
  }) => {
    await useTheme(page, theme);
    for (const path of publicPages) {
      await page.goto(path);
      await expect(page.getByRole("heading").first()).toBeAttached();
      await expectAccessible(page, path);
    }
  });

  test(`app pages have no serious accessibility problems (${theme})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await useTheme(page, theme);
    await signUp(page);
    await addData(page);
    for (const path of privatePages) {
      await page.goto(path);
      await expect(page.getByRole("heading").first()).toBeVisible();
      await page.waitForLoadState("load");
      await expectAccessible(page, path);
    }
    await page.goto("/bills");
    await page.getByRole("button", { name: "Add expense manually" }).click();
    await page.getByRole("button", { name: "Edit Cafe Mocha" }).click();
    await expectAccessible(page, "/bills with both forms open");
    await page.goto("/groups");
    for (const summary of await page.locator("summary").all()) {
      await summary.click();
    }
    await expectAccessible(page, "/groups expanded");
  });
}

test("onboarding and adding an expense work with the keyboard alone", async ({
  page,
}) => {
  await signUp(page);
  await page.goto("/bills");
  const open = page.getByRole("button", { name: "Add expense manually" });
  await expect(open).toBeVisible();
  await open.focus();
  await page.keyboard.press("Enter");
  // The first field takes focus, and Tab reaches the rest in order.
  await expect(page.getByLabel("What was it for?")).toBeFocused();
  await page.keyboard.type("Keyboard tea");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Amount (₹)")).toBeFocused();
  await page.keyboard.type("25");
  await page.keyboard.press("Enter");
  await expect(
    page
      .getByRole("region", { name: "Saved bills" })
      .getByText("Keyboard tea")
      .first(),
  ).toBeVisible();

  // Every control that takes focus shows where it is.
  await page.goto("/home");
  for (let step = 0; step < 12; step += 1) {
    await page.keyboard.press("Tab");
    const visible = await page.evaluate(() => {
      const element = document.activeElement;
      if (!element || element === document.body) return true;
      const { outlineStyle, boxShadow } = getComputedStyle(element);
      return outlineStyle !== "none" || boxShadow !== "none";
    });
    expect(visible).toBe(true);
  }
});
