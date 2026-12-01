import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { expect, test } from "./support/test";
import { signUp } from "./support/sign-up";

const distDir = process.env.E2E_DIST_DIR ?? ".next-e2e";

function filesIn(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const file = path.join(directory, name);
    return statSync(file).isDirectory() ? filesIn(file) : [file];
  });
}

test("pages and API responses carry the security headers", async ({
  request,
}) => {
  for (const url of ["/", "/sign-in", "/api/me", "/sw.js", "/offline"]) {
    const headers = (await request.get(url)).headers();
    expect(headers["content-security-policy"], url).toContain(
      "frame-ancestors 'none'",
    );
    expect(headers["content-security-policy"], url).not.toContain(
      "'unsafe-eval'",
    );
    expect(headers["x-content-type-options"], url).toBe("nosniff");
    expect(headers["referrer-policy"], url).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(headers["x-powered-by"], url).toBeUndefined();
  }
});

test("no page breaks its own content security policy", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (/content security policy/i.test(message.text())) {
      violations.push(message.text());
    }
  });
  await signUp(page);
  for (const url of ["/", "/home", "/bills", "/groups", "/goals", "/summary"]) {
    await page.goto(url);
    await page.waitForLoadState("load");
  }
  expect(violations).toEqual([]);
});

test("the browser bundle holds no server secrets", async () => {
  const bundle = [...filesIn(path.join(distDir, "static")), "public/sw.js"]
    .filter((file) => /\.(js|css|json|html|map)$/.test(file))
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  for (const secret of [
    "sk_live_e2e_not_a_real_key",
    "e2e-only-secret-do-not-use-elsewhere-32chars",
    // Only our own code reads these, so even the names should not be there.
    "VAPID_PRIVATE_KEY",
    "INVITE_TOKEN_SECRET",
    "postgresql://",
    "BEGIN PRIVATE KEY",
  ]) {
    expect(bundle.includes(secret), secret).toBe(false);
  }
});
