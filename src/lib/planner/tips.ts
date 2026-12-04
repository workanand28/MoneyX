import { normalizeExpenseName } from "../expense-suggestions";

/** The user's share of one bill, with the items it was spent on. */
export type BillPurchases = {
  sharePaise: bigint;
  items: readonly {
    name: string;
    amountPaise: bigint;
    categoryName: string | null;
  }[];
};

/** Something bought again and again over the period. */
export type Habit = {
  name: string;
  /** Bills it appears on over the period. */
  times: number;
  /** The user's share of what it cost over the period. */
  totalPaise: bigint;
};

export type SavingsTip = {
  name: string;
  /** "week" when it is bought at least twice a week, else "month". */
  per: "week" | "month";
  /** How many fewer to buy each week or month. */
  skip: number;
  /** What skipping them saves in a month. */
  monthlySavingPaise: bigint;
  /** Days sooner the goal is reached, when something is saved for it now. */
  daysSooner: number | null;
  /** Months to fund the goal from this saving alone, when nothing is now. */
  monthsToFund: number | null;
};

/** Spending a user cannot simply skip, so never suggested as a cut. */
const ESSENTIAL_CATEGORIES = new Set(["bills", "health", "housing"]);
const PERIOD_DAYS = 30;
/** Bought on at least this many bills in the period to count as a habit. */
const MIN_TIMES = 2;

/**
 * Repeat purchases over the period, biggest spend first. Each bill's share is
 * split across its items by their amounts, and an item counts once per bill.
 */
export function findHabits(bills: readonly BillPurchases[]): Habit[] {
  const habits = new Map<string, Habit>();
  for (const bill of bills) {
    const itemsPaise = bill.items.reduce(
      (total, { amountPaise }) => total + (amountPaise > 0n ? amountPaise : 0n),
      0n,
    );
    if (itemsPaise === 0n || bill.sharePaise <= 0n) continue;
    const seen = new Set<string>();
    for (const item of bill.items) {
      const key = normalizeExpenseName(item.name);
      if (
        !key ||
        item.amountPaise <= 0n ||
        ESSENTIAL_CATEGORIES.has(item.categoryName?.trim().toLowerCase() ?? "")
      ) {
        continue;
      }
      const sharePaise = (bill.sharePaise * item.amountPaise) / itemsPaise;
      const habit = habits.get(key) ?? {
        name: item.name.trim(),
        times: 0,
        totalPaise: 0n,
      };
      if (!seen.has(key)) habit.times += 1;
      seen.add(key);
      habit.totalPaise += sharePaise;
      habits.set(key, habit);
    }
  }
  return [...habits.values()]
    .filter(({ times }) => times >= MIN_TIMES)
    .sort((left, right) =>
      left.totalPaise === right.totalPaise
        ? left.name.localeCompare(right.name)
        : left.totalPaise > right.totalPaise
          ? -1
          : 1,
    );
}

function daysToSave(remainingPaise: bigint, monthlyPaise: bigint) {
  return Number((remainingPaise * BigInt(PERIOD_DAYS)) / monthlyPaise);
}

/**
 * Concrete cuts from the user's own habits, and what each does for a goal:
 * skip about half of a habit, and see how much sooner the goal is reached.
 */
export function suggestSavingsTips(input: {
  habits: readonly Habit[];
  /** What is left to save for the goal. */
  remainingPaise: bigint;
  /** What now goes toward the goal each month. */
  monthlySavingPaise: bigint;
  limit?: number;
}): SavingsTip[] {
  if (input.remainingPaise <= 0n) return [];
  const tips: SavingsTip[] = [];
  for (const habit of input.habits) {
    if (tips.length >= (input.limit ?? 3)) break;
    const averagePaise = habit.totalPaise / BigInt(habit.times);
    if (averagePaise <= 0n) continue;
    const perWeek = Math.round((habit.times * 7) / PERIOD_DAYS);
    const per = perWeek >= 2 ? "week" : "month";
    const skip = Math.max(
      1,
      Math.floor((per === "week" ? perWeek : habit.times) / 2),
    );
    // About 30/7 weeks in a month.
    const monthlySavingPaise =
      per === "week"
        ? (averagePaise * BigInt(skip) * BigInt(PERIOD_DAYS)) / 7n
        : averagePaise * BigInt(skip);
    if (monthlySavingPaise <= 0n) continue;

    let daysSooner: number | null = null;
    let monthsToFund: number | null = null;
    if (input.monthlySavingPaise > 0n) {
      daysSooner =
        daysToSave(input.remainingPaise, input.monthlySavingPaise) -
        daysToSave(
          input.remainingPaise,
          input.monthlySavingPaise + monthlySavingPaise,
        );
      if (daysSooner < 1) continue;
    } else {
      monthsToFund = Number(
        (input.remainingPaise + monthlySavingPaise - 1n) / monthlySavingPaise,
      );
    }
    tips.push({
      name: habit.name,
      per,
      skip,
      monthlySavingPaise,
      daysSooner,
      monthsToFund,
    });
  }
  return tips;
}

/** "5 days", "3 weeks" or "2 months", for how much sooner a goal is met. */
export function formatDuration(days: number) {
  if (days >= 60) {
    const months = Math.round(days / PERIOD_DAYS);
    return `${months} months`;
  }
  if (days >= 14) {
    const weeks = Math.round(days / 7);
    return `${weeks} weeks`;
  }
  return days === 1 ? "1 day" : `${days} days`;
}
