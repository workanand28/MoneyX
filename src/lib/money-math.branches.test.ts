import { describe, expect, it } from "vitest";
import { allocate, formatRupees, parseRupees } from "./money";
import {
  allocateMonthlySavings,
  calculateGoalDelayDays,
  calculateSavingsPlan,
  getCompletedSavingsCycles,
  getGoalMonthsRemaining,
  getGoalTrackingStatus,
  monthsToTarget,
  type SavingsAllocationGoal,
} from "./planner";
import { splitBill, type SplitBillInput } from "./split";

const invalidDate = new Date("invalid");

describe("money edge cases", () => {
  it("handles whole rupees, negatives and paise", () => {
    expect(parseRupees("₹ 12")).toBe(1_200n);
    expect(formatRupees(-12_345n)).toBe("-₹123.45");
    expect(formatRupees(5n)).toBe("₹0.05");
    expect(() => allocate(-1n, 2)).toThrow("negative");
  });
});

describe("split input checks", () => {
  const base: SplitBillInput = {
    members: [{ id: "a" }, { id: "b" }],
    payerId: "a",
    mode: "equal",
    items: [{ id: "i", amountPaise: 100n, categoryId: "c" }],
    charges: [],
  };
  const rule = {
    categoryId: "c",
    memberId: "a",
    mode: "exclude" as const,
    ratio: 0,
  };
  const reject = (change: Partial<SplitBillInput>, message: RegExp) =>
    expect(() => splitBill({ ...base, ...change })).toThrow(message);

  it("rejects malformed members, items and weights", () => {
    reject({ members: [] }, /unique group members/);
    reject({ members: [{ id: "a" }, { id: "a" }] }, /unique group members/);
    reject({ payerId: "x" }, /payer must be/);
    reject({ items: [] }, /at least one bill item/);
    reject(
      { items: [{ id: "i", amountPaise: -1n, categoryId: null }] },
      /negative amounts/,
    );
    reject({ mode: "by_shares" }, /every group member/);
    reject({ mode: "by_shares", shares: { a: -1, b: 1 } }, /non-negative/);
    reject({ mode: "by_shares", shares: { a: 1, b: 1, x: 1 } }, /non-member/);
    reject({ mode: "by_percentage", percentages: { a: 1, b: 1 } }, /100/);
    reject({ mode: "by_item" }, /Assign item/);
    reject(
      {
        mode: "by_item",
        itemAssignments: [{ itemId: "i", memberIds: ["x"] }],
      },
      /invalid member assignment/,
    );
  });

  it("rejects malformed category rules", () => {
    reject({ categoryRules: [{ ...rule, memberId: "x" }] }, /non-member/);
    reject({ categoryRules: [rule, rule] }, /only one rule/);
    reject({ categoryRules: [{ ...rule, ratio: 1 }] }, /invalid ratio/);
    reject(
      { categoryRules: [rule, { ...rule, memberId: "b" }] },
      /no eligible members/,
    );
  });

  it("keeps a zero charge at zero and refuses a discount above the bill", () => {
    expect(
      splitBill({ ...base, charges: [{ amountPaise: 0n }] }).chargeShares,
    ).toEqual([{ a: 0n, b: 0n }]);
    reject({ charges: [{ amountPaise: -300n }] }, /negative/);
  });

  it("applies a fixed ratio only to the members it names", () => {
    const { shares } = splitBill({
      ...base,
      categoryRules: [{ ...rule, memberId: "b", mode: "ratio", ratio: 40 }],
    });
    expect(shares).toEqual({ a: 0n, b: 100n });
  });
});

describe("planner input checks", () => {
  const plan = {
    name: "Goal",
    targetPaise: 100n,
    alreadySavedPaise: 0n,
    monthlyIncomePaise: 100n,
    months: 1,
  };
  const goal: SavingsAllocationGoal = {
    id: "g",
    priority: 1,
    targetPaise: 1_000n,
    alreadySavedPaise: 0n,
    targetDate: null,
    targetMonths: null,
  };
  const tracking = {
    targetPaise: 100n,
    initialSavedPaise: 0n,
    plannedMonthlyPaise: 60n,
    contributionsPaise: 0n,
    completedCycles: 0,
  };
  const now = new Date("2026-11-30T00:00:00.000Z");

  it("rejects invalid plans", () => {
    for (const change of [
      { name: " " },
      { targetPaise: 0n },
      { alreadySavedPaise: -1n },
      { maxSaveRatio: 2 },
      { annualInterestRateBps: -1 },
    ]) {
      expect(() => calculateSavingsPlan({ ...plan, ...change })).toThrow(
        RangeError,
      );
    }
    expect(() => monthsToTarget(-1n, 0n, 0n)).toThrow(RangeError);
    expect(() => monthsToTarget(1n, 0n, 0n, -1)).toThrow(RangeError);
    expect(monthsToTarget(1n, 1n, 0n)).toBe(0);
  });

  it("uses only what is needed when income covers the goal", () => {
    const { options, feasibleFromIncome } = calculateSavingsPlan({
      ...plan,
      monthlyIncomePaise: 1_000n,
    });
    expect(feasibleFromIncome).toBe(true);
    expect(options[0]).toMatchObject({
      fromPocketPaise: 100n,
      extraEarnPaise: 0n,
    });
  });

  it("rejects invalid allocations", () => {
    const allocateGoals = (
      goals: SavingsAllocationGoal[],
      change: Partial<Parameters<typeof allocateMonthlySavings>[0]> = {},
    ) =>
      allocateMonthlySavings({
        monthlyIncomePaise: 100n,
        goals,
        now,
        ...change,
      });
    expect(() => allocateGoals([], { monthlyIncomePaise: -1n })).toThrow();
    expect(() => allocateGoals([], { maxSaveRatio: -1 })).toThrow();
    expect(() => allocateGoals([], { now: invalidDate })).toThrow();
    expect(() => allocateGoals([goal, goal])).toThrow("unique");
    expect(() => allocateGoals([{ ...goal, priority: 0 }])).toThrow();
    expect(() => allocateGoals([{ ...goal, targetMonths: 0 }])).toThrow();
    expect(() =>
      allocateGoals([{ ...goal, targetDate: invalidDate }]),
    ).toThrow();
  });

  it("orders goals without dates, skips funded ones, and breaks ties by id", () => {
    const { allocations } = allocateMonthlySavings({
      monthlyIncomePaise: 1_000n,
      annualInterestRateBps: 100,
      now,
      goals: [
        { ...goal, id: "open" },
        { ...goal, id: "months-b", targetMonths: 2 },
        { ...goal, id: "months-a", targetMonths: 2 },
        { ...goal, id: "open-too" },
        { ...goal, id: "dated", targetDate: new Date("2026-12-30") },
        { ...goal, id: "done", targetMonths: 1, alreadySavedPaise: 1_000n },
      ],
    });
    expect(allocations.map(({ goalId }) => goalId)).toEqual([
      "dated",
      "done",
      "months-a",
      "months-b",
      "open",
      "open-too",
    ]);
    expect(allocations[1]).toMatchObject({
      monthlyRequiredPaise: 0n,
      projectedMonths: 0,
    });
    expect(
      allocateMonthlySavings({ monthlyIncomePaise: 0n, goals: [] }),
    ).toEqual({ monthlyBudgetPaise: 0n, allocations: [] });
  });

  it("counts cycles from any start day", () => {
    expect(() => getCompletedSavingsCycles(invalidDate, 1, now)).toThrow();
    expect(() => getCompletedSavingsCycles(now, 32, now)).toThrow();
    expect(getCompletedSavingsCycles(now, 1, now)).toBe(0);
    expect(
      getCompletedSavingsCycles(new Date("2026-11-01T06:00:00Z"), 15, now),
    ).toBe(1);
    expect(
      getCompletedSavingsCycles(new Date("2020-01-01"), 1),
    ).toBeGreaterThan(70);
  });

  it("caps expected savings at the target and reports every status", () => {
    expect(() =>
      getGoalTrackingStatus({ ...tracking, targetPaise: 0n }),
    ).toThrow();
    expect(
      getGoalTrackingStatus({ ...tracking, completedCycles: 5 }),
    ).toMatchObject({ status: "behind", expectedSavedPaise: 100n });
    expect(getGoalTrackingStatus(tracking).status).toBe("on_track");
    expect(
      getGoalTrackingStatus({ ...tracking, contributionsPaise: 100n }).status,
    ).toBe("done");
  });

  it("handles free purchases, no savings and invalid dates", () => {
    expect(() => calculateGoalDelayDays(-1n, 1n)).toThrow();
    expect(calculateGoalDelayDays(0n, 0n)).toBe(0n);
    expect(calculateGoalDelayDays(1n, 0n)).toBeNull();
    expect(() => getGoalMonthsRemaining(invalidDate)).toThrow();
  });
});
