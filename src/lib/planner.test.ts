import { describe, expect, it } from "vitest";
import {
  allocateMonthlySavings,
  calculateSavingsPlan,
  getCompletedSavingsCycles,
  getGoalMonthsRemaining,
  getGoalTrackingStatus,
  monthsToTarget,
} from "./planner";

describe("savings planner", () => {
  it("computes calendar-month durations", () => {
    expect(
      getGoalMonthsRemaining(
        new Date("2026-07-01T00:00:00.000Z"),
        new Date("2026-01-15T00:00:00.000Z"),
      ),
    ).toBe(6);
    const monthsFrom = (now: string, target: string) =>
      getGoalMonthsRemaining(new Date(target), new Date(now));
    expect(monthsFrom("2026-11-30T06:00:00Z", "2027-05-30")).toBe(6);
    expect(monthsFrom("2026-08-31T06:00:00Z", "2027-02-28")).toBe(6);
    expect(monthsFrom("2026-11-30T06:00:00Z", "2027-05-31")).toBe(7);
    expect(monthsFrom("2026-11-30T06:00:00Z", "2026-11-01")).toBe(1);
  });

  it("uses optional annual interest to shorten projected timelines", () => {
    expect(monthsToTarget(93_000n, 0n, 10_000n)).toBe(10);
    expect(monthsToTarget(93_000n, 0n, 10_000n, 1200)).toBe(9);
    expect(
      calculateSavingsPlan({
        name: "Interest",
        targetPaise: 100_000n,
        alreadySavedPaise: 0n,
        monthlyIncomePaise: 100_000n,
        months: 10,
        maxSaveRatio: 0.1,
        annualInterestRateBps: 12000,
      }).options.find((option) => option.id === "save-60")?.months,
    ).toBe(7);
  });

  it("allocates monthly savings by priority, then earliest deadline", () => {
    const allocation = allocateMonthlySavings({
      monthlyIncomePaise: 500_000n,
      goals: [
        {
          id: "low-priority",
          priority: 2,
          targetPaise: 1_000_000n,
          alreadySavedPaise: 0n,
          targetDate: new Date("2027-01-01T00:00:00.000Z"),
          targetMonths: 10,
        },
        {
          id: "later-deadline",
          priority: 1,
          targetPaise: 1_000_000n,
          alreadySavedPaise: 0n,
          targetDate: new Date("2027-03-01T00:00:00.000Z"),
          targetMonths: 10,
        },
        {
          id: "earlier-deadline",
          priority: 1,
          targetPaise: 1_000_000n,
          alreadySavedPaise: 0n,
          targetDate: new Date("2027-01-01T00:00:00.000Z"),
          targetMonths: 10,
        },
      ],
      now: new Date("2026-11-30T00:00:00.000Z"),
    });

    expect(allocation.monthlyBudgetPaise).toBe(300_000n);
    expect(allocation.allocations.map(({ goalId }) => goalId)).toEqual([
      "earlier-deadline",
      "later-deadline",
      "low-priority",
    ]);
    expect(
      allocation.allocations.map(
        ({ monthlyAllocatedPaise }) => monthlyAllocatedPaise,
      ),
    ).toEqual([100_000n, 100_000n, 100_000n]);
  });

  it("tracks completed cycles and reports the exact amount behind", () => {
    const startedAt = new Date("2026-11-02T00:00:00.000Z");
    const now = new Date("2027-01-02T00:00:00.000Z");
    const completedCycles = getCompletedSavingsCycles(startedAt, 1, now);
    expect(completedCycles).toBe(2);
    expect(
      getGoalTrackingStatus({
        targetPaise: 1_000_000n,
        initialSavedPaise: 0n,
        plannedMonthlyPaise: 30_000n,
        contributionsPaise: 50_000n,
        completedCycles,
      }),
    ).toEqual({
      status: "behind",
      expectedSavedPaise: 60_000n,
      actualSavedPaise: 50_000n,
      behindByPaise: 10_000n,
      progressPercent: 5,
    });
  });
});
