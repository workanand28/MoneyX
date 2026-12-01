import { expect, test, type APIRequestContext } from "@playwright/test";

// Runs against a live site: see playwright.smoke.config.ts. It signs in with a
// one-time Clerk ticket, so no password is stored and no email code is needed.
const clerkSecretKey = process.env.SMOKE_CLERK_SECRET_KEY;
const demoEmail = process.env.SMOKE_DEMO_EMAIL;

async function createSignInTicket(request: APIRequestContext) {
  const headers = { Authorization: `Bearer ${clerkSecretKey}` };
  const users = await request.get(
    `https://api.clerk.com/v1/users?email_address=${encodeURIComponent(demoEmail ?? "")}`,
    { headers },
  );
  const [user] = (await users.json()) as { id: string }[];
  expect(user, `no Clerk user has the email ${demoEmail}`).toBeTruthy();
  const token = await request.post("https://api.clerk.com/v1/sign_in_tokens", {
    headers,
    data: { user_id: user!.id, expires_in_seconds: 120 },
  });
  expect(token.ok()).toBe(true);
  return ((await token.json()) as { token: string }).token;
}

test("the site is up, installable and protected", async ({ page, request }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "MoneyX" })).toBeVisible();
  const headers = response!.headers();
  expect(headers["content-security-policy"]).toContain("frame-ancestors");
  expect(headers["x-content-type-options"]).toBe("nosniff");

  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest.name).toBe("MoneyX");
  expect((await request.get("/sw.js")).ok()).toBe(true);

  for (const path of ["/api/me", "/api/bills", "/api/summary"]) {
    expect((await request.get(path)).status(), path).toBe(401);
  }
  // 401, or 503 until reminders are configured; never open.
  const cron = await request.post("/api/cron/reminders");
  expect([401, 503]).toContain(cron.status());
  await page.goto("/home");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("the demo account can log in, add a bill and see it in the summary", async ({
  page,
  request,
}) => {
  test.skip(
    !clerkSecretKey || !demoEmail,
    "Set SMOKE_CLERK_SECRET_KEY and SMOKE_DEMO_EMAIL to test signing in.",
  );
  const ticket = await createSignInTicket(request);
  await page.goto(`/sign-in?__clerk_ticket=${ticket}`);
  await expect(page).toHaveURL(/\/home/, { timeout: 30_000 });
  await expect(
    page.getByRole("heading", { name: "MoneyX dashboard" }),
  ).toBeVisible();

  const spend = async () => {
    const body = await (await page.request.get("/api/summary")).json();
    return BigInt(body.data.spendPaise);
  };
  const before = await spend();
  const merchant = `Smoke test ${Date.now()}`;
  let billId = "";
  try {
    await page.goto("/bills");
    await page.getByRole("button", { name: "Add expense manually" }).click();
    const form = page.getByRole("region", { name: "Add expense" });
    await form.getByLabel("What was it for?").fill(merchant);
    await form.getByLabel("Amount (₹)").fill("1");
    await form.getByRole("button", { name: "Save expense" }).click();
    await expect(form.getByRole("status")).toContainText("added");

    const { data } = await (await page.request.get("/api/bills")).json();
    billId = data.bills.find(
      (bill: { merchant: string }) => bill.merchant === merchant,
    ).id;
    expect((await spend()) - before).toBe(100n);
    await page.goto("/summary");
    await expect(
      page.getByRole("heading", { name: "Month-end summary" }),
    ).toBeVisible();
  } finally {
    // Leaves the public demo as it was.
    if (billId) await page.request.delete(`/api/bills/${billId}`);
  }
  expect(await spend()).toBe(before);
});
