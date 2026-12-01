import { defineConfig, devices } from "@playwright/test";
import { appPort, appUrl } from "./e2e/support/app-url";
import {
  clerkPublicKey,
  clerkPublishableKey,
} from "./e2e/support/clerk-session";

// E2E creates many users and bills, so it only ever runs against a local
// database and stand-ins for Clerk, never the database or Clerk application in .env.
const databaseUrl =
  process.env.E2E_DATABASE_URL ??
  "postgresql://moneyx:moneyx-local@localhost:5432/moneyx";
if (!["localhost", "127.0.0.1"].includes(new URL(databaseUrl).hostname)) {
  throw new Error("E2E_DATABASE_URL must point at a local database.");
}

const clerkApiUrl = "http://127.0.0.1:54998";

export default defineConfig({
  testDir: "./e2e",
  // Runs against the live site, with its own config.
  testIgnore: "**/smoke.*",
  fullyParallel: true,
  workers: 3,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: appUrl, trace: "on-first-retry" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-chrome", use: { ...devices["Pixel 7"] } },
    // Playwright can only take a service worker offline in Chromium, so what
    // needs one is covered there.
    ...[
      // A phone's size without Playwright's phone emulation, which misplaces
      // fixed bars in WebKit on Windows when the display is scaled.
      {
        name: "webkit",
        use: {
          ...devices["Desktop Safari"],
          viewport: { width: 390, height: 844 },
        },
      },
      { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    ].map((project) => ({
      ...project,
      // Otherwise going offline and back can leave Firefox's worker stuck.
      use: { ...project.use, serviceWorkers: "block" as const },
      testIgnore: ["**/pwa.spec.ts", "**/offline.spec.ts", "**/smoke.*"],
    })),
  ],
  webServer: [
    {
      command: "node e2e/support/mock-clerk-api.mjs",
      url: `${clerkApiUrl}/health`,
      reuseExistingServer: !process.env.CI,
    },
    {
      // A production build, because the service worker is off in development.
      command: `pnpm exec prisma migrate deploy && pnpm db:seed && pnpm build:pwa && pnpm exec next start -p ${appPort}`,
      url: appUrl,
      timeout: 300_000,
      reuseExistingServer: false,
      env: {
        DATABASE_URL: databaseUrl,
        DIRECT_URL: databaseUrl,
        INVITE_TOKEN_SECRET: "e2e-only-secret-do-not-use-elsewhere-32chars",
        NEXT_DIST_DIR: process.env.E2E_DIST_DIR ?? ".next-e2e",
        CLERK_API_URL: clerkApiUrl,
        CLERK_JWT_KEY: clerkPublicKey,
        CLERK_SECRET_KEY: "sk_live_e2e_not_a_real_key",
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: clerkPublishableKey,
        NEXT_PUBLIC_CLERK_TELEMETRY_DISABLED: "1",
      },
    },
  ],
});
