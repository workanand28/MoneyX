import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { calculateSavingsPlan } from "./planner";

describe("savings planner properties", () => {
  it("rounds monthly savings up to the smallest amount that meets any target", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 1_000_000_000_000_000_000n }),
        fc.integer({ min: 1, max: 600 }),
        (remainingPaise, months) => {
          const plan = calculateSavingsPlan({
            name: "Generated goal",
            targetPaise: remainingPaise,
            alreadySavedPaise: 0n,
            monthlyIncomePaise: 0n,
            months,
          });
          const monthlyPaise = plan.requiredMonthlyPaise;

          expect(BigInt(months) * monthlyPaise).toBeGreaterThanOrEqual(
            remainingPaise,
          );
          expect(BigInt(months) * (monthlyPaise - 1n)).toBeLessThan(
            remainingPaise,
          );
        },
      ),
      { numRuns: 1_000 },
    );
  });
});
