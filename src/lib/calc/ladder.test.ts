import { describe, expect, it } from "vitest";
import { buildFdLadder } from "../instruments";

describe("fixed-deposit ladder", () => {
  it("earns about ₹434 over six months at ₹5,000 per month", () => {
    const ladder = buildFdLadder({
      monthlySavingPaise: 500_000n,
      months: 6,
      goalDays: 180,
    });

    expect(ladder.eligible).toBe(true);
    expect(ladder.installments).toHaveLength(6);
    expect(ladder.maturityDays).toBe(180);
    expect(ladder.interestPaise).toBeGreaterThanOrEqual(43_200n);
    expect(ladder.interestPaise).toBeLessThanOrEqual(43_600n);
  });

  it("stays available as days pass, with every FD maturing on the goal date", () => {
    for (const [months, goalDays] of [
      [6, 184],
      [6, 176],
      [7, 181],
      [1, 28],
    ] as const) {
      const ladder = buildFdLadder({
        monthlySavingPaise: 500_000n,
        months,
        goalDays,
      });
      expect(ladder.eligible).toBe(true);
      ladder.installments.forEach(({ tenureDays }, index) =>
        expect(tenureDays + index * 30).toBe(goalDays),
      );
    }
  });
});
