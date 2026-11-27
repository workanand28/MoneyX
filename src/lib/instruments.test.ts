import { describe, expect, it } from "vitest";
import {
  calculateRdInterestPaise,
  calculateSavingsAccountInterestPaise,
  calculateTbillInterestPaise,
  instrumentRates,
  matchInstruments,
} from "./instruments";

const now = new Date("2026-11-30T00:00:00.000Z");

function daysAfter(days: number) {
  return new Date(now.getTime() + days * 86_400_000);
}

describe("investment instrument calculators", () => {
  it("calculates RD, T-bill discount yield, and savings-account interest", () => {
    expect(calculateRdInterestPaise(500_000n, 6, 450)).toBeGreaterThan(0n);
    expect(calculateTbillInterestPaise(2_500_000n, 550, 182)).toBeGreaterThan(
      0n,
    );
    expect(
      calculateSavingsAccountInterestPaise(100_000n, 10_000n, 6, 270),
    ).toBeGreaterThan(0n);
  });

  it("includes dated source data and ranks eligible matches ahead of ineligible ones", () => {
    const matches = matchInstruments({
      goalDate: daysAfter(365),
      targetPaise: 10_000_000n,
      alreadySavedPaise: 0n,
      monthlySavingPaise: 500_000n,
      monthsUntilGoal: 12,
      now,
    });

    expect(matches.length).toBeGreaterThan(0);
    expect(
      matches.every((match) => match.sourceUrl.startsWith("https://")),
    ).toBe(true);
    expect(
      matches
        .filter((match) => match.eligible)
        .every(
          (match) => match.maturityDays !== null && match.maturityDays <= 365,
        ),
    ).toBe(true);
    expect(matches[0]?.eligible).toBe(true);
    expect(matches[0]?.rank).toBe(1);
    expect(
      instrumentRates.find((rate) => rate.id === "sbi-fd-180-210")
        ?.asOfPrecision,
    ).toBe("day");
  });

  it("does not invent a savings-account interest rate when none is sourced", () => {
    const savings = matchInstruments({
      goalDate: daysAfter(365),
      targetPaise: 10_000_000n,
      alreadySavedPaise: 0n,
      monthlySavingPaise: 500_000n,
      monthsUntilGoal: 12,
      now,
    }).find((match) => match.id === "sbi-savings-account");

    expect(savings?.eligible).toBe(true);
    expect(savings?.expectedInterestPaise).toBeNull();
    expect(savings?.reason).toContain("no current rate is available");
  });
});
