import { describe, expect, it } from "vitest";
import { calculateSavingsPlan, monthsToTarget } from "./planner";

describe("savings planner edge cases", () => {
  it("rejects a zero-month goal", () => {
    expect(() =>
      calculateSavingsPlan({
        name: "PS5",
        targetPaise: 1n,
        alreadySavedPaise: 0n,
        monthlyIncomePaise: 0n,
        months: 0,
      }),
    ).toThrow(RangeError);
  });

  it("marks an already-funded goal done", () => {
    expect(
      calculateSavingsPlan({
        name: "Funded",
        targetPaise: 100n,
        alreadySavedPaise: 100n,
        monthlyIncomePaise: 0n,
        months: 6,
      }),
    ).toMatchObject({ status: "done", requiredMonthlyPaise: 0n, options: [] });
  });

  it("caps zero-income projections at 600 months", () => {
    const plan = calculateSavingsPlan({
      name: "No income",
      targetPaise: 100n,
      alreadySavedPaise: 0n,
      monthlyIncomePaise: 0n,
      months: 6,
    });

    expect(plan.options.map(({ months }) => months)).toEqual([
      6, 600, 600, 600,
    ]);
    expect(monthsToTarget(100n, 0n, 0n)).toBe(600);
  });
});
