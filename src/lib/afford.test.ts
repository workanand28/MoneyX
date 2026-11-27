import { describe, expect, it } from "vitest";
import { calculateGoalDelayDays } from "./planner";

describe("goal affordability", () => {
  it("estimates 25 days of delay for a ₹2,500 purchase at ₹3,000 monthly savings", () => {
    const goalMonthlySavings = [300_000n, 300_000n, 300_000n];

    expect(
      goalMonthlySavings.map((monthlyPaise) =>
        calculateGoalDelayDays(250_000n, monthlyPaise),
      ),
    ).toEqual([25n, 25n, 25n]);
  });

  it("rounds a partial day up and handles goals without a monthly saving", () => {
    expect(calculateGoalDelayDays(1n, 300_000n)).toBe(1n);
    expect(calculateGoalDelayDays(250_000n, 0n)).toBeNull();
  });
});
