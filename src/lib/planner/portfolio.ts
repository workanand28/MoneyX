import { instrumentRates, matchInstruments } from "../instruments";
import {
  addCalendarMonths,
  allocateMonthlySavings,
  calculateGoalDelayDays,
  getCompletedSavingsCycles,
  getGoalMonthsRemaining,
  getGoalTrackingStatus,
} from "../planner";

export const DEFAULT_MAX_SAVE_RATIO = 0.6;

export type PlannableGoal = {
  id: string;
  priority: number;
  targetPaise: bigint;
  alreadySavedPaise: bigint;
  targetDate: Date | null;
  targetMonths: number | null;
  plannedMonthlyPaise: bigint | null;
  plannedMonths: number | null;
  completedCycles: number;
};

export type Portfolio = ReturnType<typeof allocateGoals>;

export function goalMonthsRemaining(
  goal: Pick<PlannableGoal, "targetDate" | "targetMonths" | "plannedMonths">,
  now: Date,
): number {
  return goal.targetDate
    ? getGoalMonthsRemaining(goal.targetDate, now)
    : (goal.targetMonths ?? goal.plannedMonths ?? 1);
}

export function allocateGoals(input: {
  monthlyIncomePaise: bigint;
  maxSaveRatio: number;
  goals: readonly PlannableGoal[];
  now: Date;
}) {
  return allocateMonthlySavings({
    ...input,
    goals: input.goals.map((goal) => ({
      ...goal,
      targetMonths:
        goal.plannedMonths !== null
          ? Math.max(1, goal.plannedMonths - goal.completedCycles)
          : goalMonthsRemaining(goal, input.now),
    })),
  });
}

/** What goes toward a goal each month: the picked plan, else its allocation. */
export function monthlySavingForGoal(
  goal: PlannableGoal,
  portfolio: Portfolio,
): bigint {
  return (
    goal.plannedMonthlyPaise ??
    portfolio.allocations.find(({ goalId }) => goalId === goal.id)
      ?.monthlyAllocatedPaise ??
    0n
  );
}

export type GoalDelay = {
  goalId: string;
  funded: boolean;
  /** null when nothing is being saved, so no delay can be estimated. */
  delayDays: bigint | null;
};

export function calculateGoalDelays(
  pricePaise: bigint,
  goals: readonly PlannableGoal[],
  portfolio: Portfolio,
): GoalDelay[] {
  return goals.map((goal) => {
    const funded = goal.alreadySavedPaise >= goal.targetPaise;
    return {
      goalId: goal.id,
      funded,
      delayDays: funded
        ? 0n
        : calculateGoalDelayDays(
            pricePaise,
            monthlySavingForGoal(goal, portfolio),
          ),
    };
  });
}

export function recommendInstruments(
  goal: PlannableGoal,
  portfolio: Portfolio,
  now: Date,
) {
  const monthsUntilGoal = goalMonthsRemaining(goal, now);
  return matchInstruments({
    goalDate: goal.targetDate ?? addCalendarMonths(now, monthsUntilGoal),
    targetPaise: goal.targetPaise,
    alreadySavedPaise: goal.alreadySavedPaise,
    monthlySavingPaise: monthlySavingForGoal(goal, portfolio),
    monthsUntilGoal,
    now,
    rates: instrumentRates,
  });
}

export type TrackedGoal = {
  targetPaise: bigint;
  targetMonths: number | null;
  alreadySavedPaise: bigint;
  plannedMonthlyPaise: bigint | null;
  plannedStartedAt: Date | null;
  createdAt: Date;
  contributions: readonly { amountPaise: bigint; contributedAt: Date }[];
};

export function trackGoal(goal: TrackedGoal, cycleDay: number, now: Date) {
  // Savings logged before the plan was picked are its starting balance.
  const trackedSince = goal.plannedStartedAt ?? goal.createdAt;
  const contributionsPaise = goal.contributions
    .filter(({ contributedAt }) => contributedAt >= trackedSince)
    .reduce((total, { amountPaise }) => total + amountPaise, 0n);
  const initialSavedPaise =
    goal.alreadySavedPaise > contributionsPaise
      ? goal.alreadySavedPaise - contributionsPaise
      : 0n;
  const months = BigInt(goal.targetMonths ?? 1);
  const remainingPaise =
    goal.targetPaise > initialSavedPaise
      ? goal.targetPaise - initialSavedPaise
      : 0n;
  const monthlyRequiredPaise =
    goal.plannedMonthlyPaise ?? (remainingPaise + months - 1n) / months;
  const completedCycles = getCompletedSavingsCycles(
    trackedSince,
    cycleDay,
    now,
  );
  return {
    ...getGoalTrackingStatus({
      targetPaise: goal.targetPaise,
      initialSavedPaise,
      plannedMonthlyPaise: monthlyRequiredPaise,
      contributionsPaise,
      completedCycles,
    }),
    monthlyRequiredPaise,
    completedCycles,
  };
}
