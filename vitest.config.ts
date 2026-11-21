import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "scripts/**/*.test.ts", "prisma/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/lib/**/*.{ts,tsx}"],
      thresholds: {
        lines: 80,
        "src/lib/money.ts": { branches: 100 },
        "src/lib/balances.ts": { branches: 100 },
        "src/lib/ocr/**": { lines: 88 },
        "src/lib/ocr/parse.ts": { lines: 95 },
        "src/lib/split.ts": { branches: 100 },
        "src/lib/planner.ts": { branches: 100 },
      },
    },
  },
});
