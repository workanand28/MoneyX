import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.SMOKE_URL;
if (!baseURL) throw new Error("Set SMOKE_URL to the deployed site.");

export default defineConfig({
  testDir: "./e2e",
  testMatch: "smoke.prod.spec.ts",
  timeout: 90_000,
  retries: 1,
  workers: 1,
  reporter: "list",
  // No traces: they would record the one-time sign-in ticket.
  use: { baseURL, trace: "off" },
  projects: [{ name: "mobile-chrome", use: { ...devices["Pixel 7"] } }],
});
