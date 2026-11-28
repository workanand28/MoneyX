export type SavingsOptionId = "hit-date" | "hybrid" | "save-80" | "save-60";

export type SavingsOption = {
  id: SavingsOptionId;
  fromPocketPaise: bigint;
  extraEarnPaise: bigint;
  months: number;
};

export type SavingsPlanInput = {
  name: string;
  targetPaise: bigint;
  alreadySavedPaise: bigint;
  monthlyIncomePaise: bigint;
  months: number;
  maxSaveRatio?: number;
  annualInterestRateBps?: number;
};

export type SavingsPlan = {
  goal: { name: string; targetPaise: bigint; months: number };
  monthlyIncomePaise: bigint;
  requiredMonthlyPaise: bigint;
  feasibleFromIncome: boolean;
  shortfallMonthlyPaise: bigint;
  status: "active" | "done";
  options: SavingsOption[];
};

const MAX_PLANNING_MONTHS = 600;
const MONTHLY_INTEREST_DENOMINATOR = 120_000n;

function ceilDivide(amount: bigint, divisor: bigint): bigint {
  return amount === 0n ? 0n : (amount + divisor - 1n) / divisor;
}

export function monthsToTarget(
  targetPaise: bigint,
  alreadySavedPaise: bigint,
  monthlySavingPaise: bigint,
  annualInterestRateBps = 0,
): number {
  if (targetPaise < 0n || alreadySavedPaise < 0n || monthlySavingPaise < 0n) {
    throw new RangeError("Goal and savings amounts cannot be negative.");
  }
  if (
    !Number.isSafeInteger(annualInterestRateBps) ||
    annualInterestRateBps < 0 ||
    annualInterestRateBps > 1_000_000
  ) {
    throw new RangeError("Annual interest rate must be valid basis points.");
  }

  if (alreadySavedPaise >= targetPaise) return 0;
  if (monthlySavingPaise === 0n && annualInterestRateBps === 0) {
    return MAX_PLANNING_MONTHS;
  }

  const monthlyRateNumerator =
    MONTHLY_INTEREST_DENOMINATOR + BigInt(annualInterestRateBps);
  let balance = alreadySavedPaise;
  for (let month = 1; month <= MAX_PLANNING_MONTHS; month += 1) {
    balance += monthlySavingPaise;
    balance = (balance * monthlyRateNumerator) / MONTHLY_INTEREST_DENOMINATOR;
    if (balance >= targetPaise) return month;
  }
  return MAX_PLANNING_MONTHS;
}

function ratioOf(amount: bigint, ratio: number): bigint {
  const basisPoints = BigInt(Math.round(ratio * 10_000));
  return (amount * basisPoints) / 10_000n;
}

export function calculateSavingsPlan(input: SavingsPlanInput): SavingsPlan {
  if (!input.name.trim()) throw new RangeError("Goal name is required.");
  if (input.targetPaise <= 0n) {
    throw new RangeError("Goal target must be greater than zero.");
  }
  if (input.alreadySavedPaise < 0n || input.monthlyIncomePaise < 0n) {
    throw new RangeError("Savings and income cannot be negative.");
  }
  if (!Number.isInteger(input.months) || input.months < 1) {
    throw new RangeError("Goal duration must be at least one month.");
  }

  const maxSaveRatio = input.maxSaveRatio ?? 0.6;
  if (!Number.isFinite(maxSaveRatio) || maxSaveRatio < 0 || maxSaveRatio > 1) {
    throw new RangeError("Maximum savings ratio must be between 0 and 1.");
  }
  const annualInterestRateBps = input.annualInterestRateBps ?? 0;
  if (
    !Number.isSafeInteger(annualInterestRateBps) ||
    annualInterestRateBps < 0 ||
    annualInterestRateBps > 1_000_000
  ) {
    throw new RangeError("Annual interest rate must be valid basis points.");
  }

  const remainingPaise =
    input.targetPaise > input.alreadySavedPaise
      ? input.targetPaise - input.alreadySavedPaise
      : 0n;
  const requiredMonthlyPaise = ceilDivide(remainingPaise, BigInt(input.months));
  const maxPocketSaving = ratioOf(input.monthlyIncomePaise, maxSaveRatio);
  const hybridExtra = ratioOf(input.monthlyIncomePaise, 0.8);
  const save80 = ratioOf(input.monthlyIncomePaise, 0.8);
  const save60 = maxPocketSaving;
  const hitDatePocketSaving =
    requiredMonthlyPaise < maxPocketSaving
      ? requiredMonthlyPaise
      : maxPocketSaving;

  const options: SavingsOption[] =
    remainingPaise === 0n
      ? []
      : [
          {
            id: "hit-date",
            fromPocketPaise: hitDatePocketSaving,
            extraEarnPaise:
              requiredMonthlyPaise > hitDatePocketSaving
                ? requiredMonthlyPaise - hitDatePocketSaving
                : 0n,
            months: input.months,
          },
          {
            id: "hybrid",
            fromPocketPaise: maxPocketSaving,
            extraEarnPaise: hybridExtra,
            months: monthsToTarget(
              input.targetPaise,
              input.alreadySavedPaise,
              maxPocketSaving + hybridExtra,
              annualInterestRateBps,
            ),
          },
          {
            id: "save-80",
            fromPocketPaise: save80,
            extraEarnPaise: 0n,
            months: monthsToTarget(
              input.targetPaise,
              input.alreadySavedPaise,
              save80,
              annualInterestRateBps,
            ),
          },
          {
            id: "save-60",
            fromPocketPaise: save60,
            extraEarnPaise: 0n,
            months: monthsToTarget(
              input.targetPaise,
              input.alreadySavedPaise,
              save60,
              annualInterestRateBps,
            ),
          },
        ];

  return {
    goal: {
      name: input.name.trim(),
      targetPaise: input.targetPaise,
      months: input.months,
    },
    monthlyIncomePaise: input.monthlyIncomePaise,
    requiredMonthlyPaise,
    feasibleFromIncome: requiredMonthlyPaise <= maxPocketSaving,
    shortfallMonthlyPaise:
      requiredMonthlyPaise > input.monthlyIncomePaise
        ? requiredMonthlyPaise - input.monthlyIncomePaise
        : 0n,
    status: remainingPaise === 0n ? "done" : "active",
    options,
  };
}

export type SavingsAllocationGoal = {
  id: string;
  priority: number;
  targetPaise: bigint;
  alreadySavedPaise: bigint;
  targetDate: Date | null;
  targetMonths: number | null;
};

export type SavingsAllocation = {
  goalId: string;
  monthlyRequiredPaise: bigint;
  monthlyAllocatedPaise: bigint;
  projectedMonths: number;
};

export function allocateMonthlySavings(input: {
  monthlyIncomePaise: bigint;
  maxSaveRatio?: number;
  goals: readonly SavingsAllocationGoal[];
  now?: Date;
  annualInterestRateBps?: number;
}): { monthlyBudgetPaise: bigint; allocations: SavingsAllocation[] } {
  if (input.monthlyIncomePaise < 0n) {
    throw new RangeError("Monthly income cannot be negative.");
  }
  const maxSaveRatio = input.maxSaveRatio ?? 0.6;
  if (!Number.isFinite(maxSaveRatio) || maxSaveRatio < 0 || maxSaveRatio > 1) {
    throw new RangeError("Maximum savings ratio must be between 0 and 1.");
  }
  const ids = new Set<string>();
  for (const goal of input.goals) {
    if (!goal.id || ids.has(goal.id)) {
      throw new RangeError("Savings goals require unique IDs.");
    }
    ids.add(goal.id);
    if (
      !Number.isSafeInteger(goal.priority) ||
      goal.priority < 1 ||
      goal.targetPaise <= 0n ||
      goal.alreadySavedPaise < 0n ||
      (goal.targetMonths !== null &&
        (!Number.isInteger(goal.targetMonths) || goal.targetMonths < 1)) ||
      (goal.targetDate !== null && !Number.isFinite(goal.targetDate.getTime()))
    ) {
      throw new RangeError("A savings goal has invalid planning values.");
    }
  }

  const now = input.now ?? new Date();
  if (!Number.isFinite(now.getTime())) {
    throw new RangeError("Planning date must be valid.");
  }
  const monthlyBudgetPaise = ratioOf(input.monthlyIncomePaise, maxSaveRatio);
  const orderedGoals = [...input.goals].sort((left, right) => {
    if (left.priority !== right.priority) return left.priority - right.priority;
    const leftDeadline =
      left.targetDate?.getTime() ??
      now.getTime() +
        (left.targetMonths ?? MAX_PLANNING_MONTHS) * 30 * 24 * 60 * 60 * 1000;
    const rightDeadline =
      right.targetDate?.getTime() ??
      now.getTime() +
        (right.targetMonths ?? MAX_PLANNING_MONTHS) * 30 * 24 * 60 * 60 * 1000;
    return leftDeadline - rightDeadline || left.id.localeCompare(right.id);
  });

  let remainingBudget = monthlyBudgetPaise;
  const allocations = orderedGoals.map((goal) => {
    const months =
      goal.targetMonths ??
      (goal.targetDate
        ? getGoalMonthsRemaining(goal.targetDate, now)
        : MAX_PLANNING_MONTHS);
    const remainingPaise =
      goal.targetPaise > goal.alreadySavedPaise
        ? goal.targetPaise - goal.alreadySavedPaise
        : 0n;
    const monthlyRequiredPaise = ceilDivide(remainingPaise, BigInt(months));
    const monthlyAllocatedPaise =
      monthlyRequiredPaise < remainingBudget
        ? monthlyRequiredPaise
        : remainingBudget;
    remainingBudget -= monthlyAllocatedPaise;
    return {
      goalId: goal.id,
      monthlyRequiredPaise,
      monthlyAllocatedPaise,
      projectedMonths:
        remainingPaise === 0n
          ? 0
          : monthsToTarget(
              goal.targetPaise,
              goal.alreadySavedPaise,
              monthlyAllocatedPaise,
              input.annualInterestRateBps ?? 0,
            ),
    };
  });
  return { monthlyBudgetPaise, allocations };
}

export function getCompletedSavingsCycles(
  startedAt: Date,
  cycleDay: number,
  now = new Date(),
): number {
  if (
    !Number.isFinite(startedAt.getTime()) ||
    !Number.isFinite(now.getTime())
  ) {
    throw new RangeError("Savings cycle dates must be valid.");
  }
  if (!Number.isInteger(cycleDay) || cycleDay < 1 || cycleDay > 31) {
    throw new RangeError("Cycle day must be between 1 and 31.");
  }
  if (now.getTime() <= startedAt.getTime()) return 0;

  const startParts = new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    timeZone: "Asia/Kolkata",
  }).formatToParts(startedAt);
  let year = Number(startParts.find(({ type }) => type === "year")?.value);
  let month =
    Number(startParts.find(({ type }) => type === "month")?.value) - 1;
  const startDay = Number(
    startParts.find(({ type }) => type === "day")?.value,
  );
  let boundary = getKolkataCycleBoundary(year, month, cycleDay);
  const effectiveStartDay = Math.min(
    cycleDay,
    new Date(Date.UTC(year, month + 1, 0)).getUTCDate(),
  );
  if (
    startDay >= effectiveStartDay ||
    boundary.getTime() <= startedAt.getTime()
  ) {
    month += 1;
    boundary = getKolkataCycleBoundary(year, month, cycleDay);
  }
  let completed = 0;
  while (boundary.getTime() <= now.getTime()) {
    completed += 1;
    month += 1;
    year += Math.floor(month / 12);
    month %= 12;
    boundary = getKolkataCycleBoundary(year, month, cycleDay);
  }
  return completed;
}

export function getGoalTrackingStatus(input: {
  targetPaise: bigint;
  initialSavedPaise: bigint;
  plannedMonthlyPaise: bigint;
  contributionsPaise: bigint;
  completedCycles: number;
}): {
  status: "done" | "on_track" | "behind";
  expectedSavedPaise: bigint;
  actualSavedPaise: bigint;
  behindByPaise: bigint;
  progressPercent: number;
} {
  if (
    input.targetPaise <= 0n ||
    input.initialSavedPaise < 0n ||
    input.plannedMonthlyPaise < 0n ||
    input.contributionsPaise < 0n ||
    !Number.isSafeInteger(input.completedCycles) ||
    input.completedCycles < 0
  ) {
    throw new RangeError("Goal tracking values must be non-negative.");
  }
  const actualSavedPaise = input.initialSavedPaise + input.contributionsPaise;
  const expectedSavedPaise =
    input.initialSavedPaise +
    input.plannedMonthlyPaise * BigInt(input.completedCycles);
  const expectedCapped =
    expectedSavedPaise > input.targetPaise
      ? input.targetPaise
      : expectedSavedPaise;
  const behindByPaise =
    expectedCapped > actualSavedPaise ? expectedCapped - actualSavedPaise : 0n;
  const progressPercent =
    Number((actualSavedPaise * 10_000n) / input.targetPaise) / 100;
  return {
    status:
      actualSavedPaise >= input.targetPaise
        ? "done"
        : behindByPaise > 0n
          ? "behind"
          : "on_track",
    expectedSavedPaise: expectedCapped,
    actualSavedPaise,
    behindByPaise,
    progressPercent,
  };
}

export function calculateGoalDelayDays(
  pricePaise: bigint,
  monthlySavingPaise: bigint,
): bigint | null {
  if (pricePaise < 0n || monthlySavingPaise < 0n) {
    throw new RangeError("Price and monthly savings cannot be negative.");
  }
  if (pricePaise === 0n) return 0n;
  if (monthlySavingPaise === 0n) return null;
  return (pricePaise * 30n + monthlySavingPaise - 1n) / monthlySavingPaise;
}

export function getGoalMonthsRemaining(
  targetDate: Date,
  now = new Date(),
): number {
  if (
    !Number.isFinite(targetDate.getTime()) ||
    !Number.isFinite(now.getTime())
  ) {
    throw new RangeError("Goal dates must be valid.");
  }
  const target = Date.UTC(
    targetDate.getUTCFullYear(),
    targetDate.getUTCMonth(),
    targetDate.getUTCDate(),
  );
  // Calendar months, so 30 Nov to 30 May is 6 and not 181 days / 30 = 7.
  const wholeMonths =
    (targetDate.getUTCFullYear() - now.getUTCFullYear()) * 12 +
    (targetDate.getUTCMonth() - now.getUTCMonth());
  const months =
    addCalendarMonths(now, wholeMonths).getTime() >= target
      ? wholeMonths
      : wholeMonths + 1;
  return Math.max(1, months);
}

/** UTC midnight `months` later, clamped to the last day of a shorter month. */
export function addCalendarMonths(from: Date, months: number): Date {
  const year = from.getUTCFullYear();
  const month = from.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(from.getUTCDate(), lastDay)));
}
import { getKolkataCycleBoundary } from "./cycle";

