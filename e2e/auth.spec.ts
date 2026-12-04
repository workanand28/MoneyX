import { expect, test } from "./support/test";
import { signUp } from "./support/sign-up";

test("new users complete onboarding, and reach home", async ({ page }) => {
  test.setTimeout(90_000);

  await signUp(page);
  await expect(page).toHaveURL(/\/home$/);
  await expect(
    page.getByRole("heading", { name: "MoneyX dashboard" }),
  ).toBeVisible();

  await page.goto("/bills");
  const imageInput = page.getByLabel("Capture or choose a bill photo");
  await expect(imageInput).toHaveAttribute("accept", "image/*");
  await expect(imageInput).toHaveAttribute("capture", "environment");

  const imageDataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 2400;
    canvas.height = 1200;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create bill image fixture");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#111";
    context.font = "48px sans-serif";
    context.fillText("MoneyX test receipt", 80, 120);
    return canvas.toDataURL("image/jpeg", 0.9);
  });
  const encodedImage = imageDataUrl.split(",")[1];
  if (!encodedImage) throw new Error("Could not encode bill image fixture");

  const nonGetRequests: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" && request.method() !== "HEAD") {
      nonGetRequests.push(request.url());
    }
  });
  await expect(imageInput).toBeEnabled();
  await imageInput.setInputFiles({
    name: "bill.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from(encodedImage, "base64"),
  });
  await expect(page.getByAltText("Resized bill preview")).toBeVisible();
  await expect(page.getByText(/Resized to 1600 × 800 px/)).toBeVisible();
  await expect(
    page.getByText("A separate thresholded image is ready for on-device OCR."),
  ).toBeVisible();
  // Engines draw the canvas text a little differently, and OCR has read
  // "MoneyX" as "MoneyxX"; recognizing the rest shows it ran on the device.
  await expect(
    page.getByRole("region", { name: "Recognized text" }),
  ).toContainText(/test receipt/i, { timeout: 60_000 });
  expect(nonGetRequests).toEqual([]);
});

test("logged-out users are redirected from protected pages", async ({
  page,
}) => {
  await page.goto("/home");
  const url = new URL(page.url());
  expect(url.pathname).toBe("/sign-in");
  expect(url.searchParams.get("redirect_url")).toBe("/home");
});

test("nested app routes and onboarding require a session", async ({ page }) => {
  for (const route of [
    "/bills",
    "/groups",
    "/goals",
    "/summary",
    "/onboarding",
  ]) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/sign-in/);
  }
});

test("landing page offers access to the app", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "MoneyX" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open app" })).toBeVisible();
});

test("sign-in and sign-up have their own pages", async ({ page }) => {
  for (const [path, heading] of [
    ["/sign-in", "Sign in to MoneyX"],
    ["/sign-up", "Create your MoneyX account"],
  ] as const) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: heading })).toBeAttached();
  }
});

test("profile writes require a valid session", async ({ request }) => {
  const response = await request.patch("/api/me", {
    data: { monthlyIncomePaise: "500000", cycleDay: 1 },
  });
  expect(response.status()).toBe(401);
});
