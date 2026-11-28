import { describe, expect, it } from "vitest";
import { calculateSavingsPlan } from "./planner";

describe("documented PS5 savings plan", () => {
  it("matches the required amount, shortfall, and all four timelines", () => {
    const plan = calculateSavingsPlan({
      name: "PS5",
      targetPaise: 6_999_000n,
      alreadySavedPaise: 0n,
      monthlyIncomePaise: 500_000n,
      months: 6,
    });

    expect(plan.requiredMonthlyPaise).toBe(1_166_500n);
    expect(plan.shortfallMonthlyPaise).toBe(666_500n);
    expect(plan.feasibleFromIncome).toBe(false);
    expect(plan.options.map(({ months }) => months)).toEqual([6, 10, 18, 24]);
  });
});
