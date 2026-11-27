import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { matchInstruments } from "./instruments";

describe("instrument maturity properties", () => {
  it("never marks an instrument eligible if it matures after the goal date", () => {
    const now = new Date("2026-11-30T00:00:00.000Z");
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5_000 }),
        fc.bigInt({ min: 0n, max: 10_000_000n }),
        (goalDays, monthlySavingPaise) => {
          const matches = matchInstruments({
            goalDate: new Date(now.getTime() + goalDays * 86_400_000),
            targetPaise: 100_000_000n,
            alreadySavedPaise: 0n,
            monthlySavingPaise,
            monthsUntilGoal: Math.max(1, Math.ceil(goalDays / 30)),
            now,
          });
          expect(
            matches
              .filter((match) => match.eligible)
              .every(
                (match) =>
                  match.maturityDays !== null && match.maturityDays <= goalDays,
              ),
          ).toBe(true);
        },
      ),
      { numRuns: 500 },
    );
  });
});
