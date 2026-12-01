import { expect, test } from "./support/test";

test("the manifest exposes install metadata and icons", async ({ request }) => {
  const manifestResponse = await request.get("/manifest.webmanifest");
  expect(manifestResponse.ok()).toBeTruthy();

  const manifest = await manifestResponse.json();
  expect(manifest).toMatchObject({
    name: "MoneyX",
    short_name: "MoneyX",
    display: "standalone",
    theme_color: "#163300",
    icons: expect.arrayContaining([
      expect.objectContaining({ src: "/icon-192.png", sizes: "192x192" }),
      expect.objectContaining({ src: "/icon-512.png", sizes: "512x512" }),
      expect.objectContaining({
        src: "/icon-maskable.png",
        purpose: "maskable",
      }),
    ]),
  });

  const maskableIcon = await request.get("/icon-maskable.png");
  expect(maskableIcon.ok()).toBeTruthy();
  expect(maskableIcon.headers()["content-type"]).toContain("image/png");
});

test("the app is installable and serves /offline with the network off", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.evaluate(async () => {
    const { active } = await navigator.serviceWorker.ready;
    if (active?.state !== "activated") {
      await new Promise<void>((resolve) =>
        active?.addEventListener("statechange", () => {
          if (active.state === "activated") resolve();
        }),
      );
    }
  });
  await page.reload();
  expect(
    await page.evaluate(() => navigator.serviceWorker.controller !== null),
  ).toBe(true);

  const devtools = await context.newCDPSession(page);
  const { installabilityErrors } = await devtools.send(
    "Page.getInstallabilityErrors",
  );
  // Automated contexts are incognito, which Chrome never allows installing from.
  expect(
    installabilityErrors
      .map(({ errorId }) => errorId)
      .filter((errorId) => errorId !== "in-incognito"),
  ).toEqual([]);

  await context.setOffline(true);
  // "/never-visited" was never cached, so it falls back to the offline screen.
  for (const path of ["/offline", "/never-visited"]) {
    // Hydration's history updates can abort a navigation, so retry it.
    await expect(async () => {
      await page.goto(path);
      await expect(
        page.getByRole("heading", { name: "You are offline" }),
      ).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
  }
});

test("the browser install prompt appears and calls the deferred prompt", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForTimeout(250);
  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    Object.defineProperties(event, {
      prompt: { value: () => Promise.resolve() },
      userChoice: {
        value: Promise.resolve({ outcome: "accepted", platform: "webapp" }),
      },
    });
    window.dispatchEvent(event);
  });

  await page.getByRole("button", { name: "Install MoneyX" }).click();
  await expect(
    page.getByRole("button", { name: "Install MoneyX" }),
  ).toHaveCount(0);
});

test("iOS Safari receives Add to Home Screen instructions", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    });
  });
  await page.goto("/");

  await expect(page.getByText("Add MoneyX to your Home Screen")).toBeVisible();
  await expect(page.getByText(/Tap Share/)).toBeVisible();
});
