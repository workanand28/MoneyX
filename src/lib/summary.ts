import {
  formatCycleBounds,
  getCurrentBillCycleBounds,
  getCycleBounds,
  getCycleKey,
  getKolkataDate,
  isDateInCycle,
  shiftCycleKey,
  type BillCycleBounds,
} from "./cycle";
import { aggregateCategorySpending } from "./planner/spending";

export type SummaryBill = {
  id: string;
  merchant: string;
  /** YYYY-MM-DD, the calendar date in India. */
  billDate: string;
  sharePaise: bigint;
  items: readonly {
    amountPaise: bigint;
    categoryName: string | null;
  }[];
};

export type SummaryGoal = {
  id: string;
  name: string;
  targetPaise: bigint;
  savedPaise: bigint;
  priority: number;
  targetDate?: Date | null;
  /** What the chosen plan takes from income each cycle. */
  plannedPocketPaise?: bigint | null;
  contributions?: readonly { amountPaise: bigint; contributedAt: Date }[];
};

export type SummaryIncome = { amountPaise: bigint; receivedAt: Date };

export type SummaryDebt = { userId: string; name: string; amountPaise: bigint };

export type MonthEndSummary = {
  cycleKey: string;
  cycleLabel: string;
  cycle: BillCycleBounds;
  previousCycle: BillCycleBounds;
  isCurrentCycle: boolean;
  spendPaise: bigint;
  previousSpendPaise: bigint;
  /** null when the previous cycle had no spend to compare with. */
  changePercent: number | null;
  byCategory: {
    name: string;
    amountPaise: bigint;
    previousAmountPaise: bigint;
  }[];
  topBills: {
    id: string;
    merchant: string;
    billDate: string;
    amountPaise: bigint;
  }[];
  owedToYou: SummaryDebt[];
  owedByYou: SummaryDebt[];
  goals: {
    id: string;
    name: string;
    targetPaise: bigint;
    savedPaise: bigint;
    progressPercent: number;
    suggestedPaise: bigint;
  }[];
  incomePaise: bigint;
  surplusPaise: bigint;
  /** Already moved to goals this cycle, so not offered by the split again. */
  contributedPaise: bigint;
  unallocatedPaise: bigint;
  daysLeftInCycle: number;
  reservedForGoalsPaise: bigint;
  safeToSpendPerDayPaise: bigint;
};

const UNCATEGORIZED = "Uncategorized";
const DAY_MS = 24 * 60 * 60 * 1000;

const max = (left: bigint, right: bigint) => (left > right ? left : right);
const min = (left: bigint, right: bigint) => (left < right ? left : right);

function sum(amounts: readonly bigint[]) {
  return amounts.reduce((total, amount) => total + amount, 0n);
}

function categoryAmounts(bills: readonly SummaryBill[]) {
  const totals = new Map<string, bigint>();
  const addTo = (name: string, amount: bigint) =>
    totals.set(name, (totals.get(name) ?? 0n) + amount);

  for (const { categoryName, amountPaise } of aggregateCategorySpending(
    bills,
  )) {
    addTo(categoryName ?? UNCATEGORIZED, amountPaise);
  }
  // A bill with no priced items has nothing to categorize its share by.
  for (const bill of bills) {
    if (bill.items.every(({ amountPaise }) => amountPaise === 0n)) {
      addTo(UNCATEGORIZED, bill.sharePaise);
    }
  }
  return totals;
}

/**
 * What one member owes and is owed, from each group's settle-up transfers. Only
 * transfers they are part of count: in a group of three, what a second member
 * owes a third is not theirs.
 */
export function collectPersonalDebts(
  userId: string,
  groups: readonly {
    names: ReadonlyMap<string, string>;
    transfers: readonly {
      fromUserId: string;
      toUserId: string;
      amountPaise: bigint;
    }[];
  }[],
): { owedToYou: SummaryDebt[]; owedByYou: SummaryDebt[] } {
  const owedToYou = new Map<string, SummaryDebt>();
  const owedByYou = new Map<string, SummaryDebt>();
  for (const { names, transfers } of groups) {
    for (const { fromUserId, toUserId, amountPaise } of transfers) {
      if (fromUserId !== userId && toUserId !== userId) continue;
      const rows = toUserId === userId ? owedToYou : owedByYou;
      const otherId = toUserId === userId ? fromUserId : toUserId;
      rows.set(otherId, {
        userId: otherId,
        name: rows.get(otherId)?.name ?? names.get(otherId) ?? "Former member",
        amountPaise: (rows.get(otherId)?.amountPaise ?? 0n) + amountPaise,
      });
    }
  }
  const largestFirst = (left: SummaryDebt, right: SummaryDebt) =>
    left.amountPaise === right.amountPaise
      ? left.name.localeCompare(right.name)
      : left.amountPaise > right.amountPaise
        ? -1
        : 1;
  return {
    owedToYou: [...owedToYou.values()].sort(largestFirst),
    owedByYou: [...owedByYou.values()].sort(largestFirst),
  };
}

/** The requested cycle, or the current one; never a cycle in the future. */
export function resolveSummaryCycle(
  cycleDay: number,
  now: Date,
  cycleKey?: string,
) {
  const currentKey = getCycleKey(getCurrentBillCycleBounds(cycleDay, now));
  const key = cycleKey && cycleKey < currentKey ? cycleKey : currentKey;
  return {
    key,
    isCurrent: key === currentKey,
    cycle: getCycleBounds(key, cycleDay),
    previousCycle: getCycleBounds(shiftCycleKey(key, -1), cycleDay),
  };
}

export function buildMonthEndSummary(input: {
  cycleDay: number;
  now: Date;
  cycleKey?: string;
  bills: readonly SummaryBill[];
  monthlyIncomePaise: bigint;
  extraIncome?: readonly SummaryIncome[];
  goals: readonly SummaryGoal[];
  owedToYou?: readonly SummaryDebt[];
  owedByYou?: readonly SummaryDebt[];
}): MonthEndSummary {
  const { key, isCurrent, cycle, previousCycle } = resolveSummaryCycle(
    input.cycleDay,
    input.now,
    input.cycleKey,
  );
  const inCycle = (instant: Date) =>
    isDateInCycle(getKolkataDate(instant), cycle);

  const currentBills = input.bills.filter((bill) =>
    isDateInCycle(bill.billDate, cycle),
  );
  const previousBills = input.bills.filter((bill) =>
    isDateInCycle(bill.billDate, previousCycle),
  );
  const spendPaise = sum(currentBills.map(({ sharePaise }) => sharePaise));
  const previousSpendPaise = sum(
    previousBills.map(({ sharePaise }) => sharePaise),
  );
  const changePercent =
    previousSpendPaise === 0n
      ? null
      : Number(
          ((spendPaise - previousSpendPaise) * 10_000n) / previousSpendPaise,
        ) / 100;

  const currentCategories = categoryAmounts(currentBills);
  const previousCategories = categoryAmounts(previousBills);
  const byCategory = [
    ...new Set([...currentCategories.keys(), ...previousCategories.keys()]),
  ]
    .map((name) => ({
      name,
      amountPaise: currentCategories.get(name) ?? 0n,
      previousAmountPaise: previousCategories.get(name) ?? 0n,
    }))
    .filter(
      ({ amountPaise, previousAmountPaise }) =>
        amountPaise !== 0n || previousAmountPaise !== 0n,
    )
    .sort((left, right) =>
      left.amountPaise === right.amountPaise
        ? left.name.localeCompare(right.name)
        : left.amountPaise > right.amountPaise
          ? -1
          : 1,
    );

  const incomePaise =
    input.monthlyIncomePaise +
    sum(
      (input.extraIncome ?? [])
        .filter(({ receivedAt }) => inCycle(receivedAt))
        .map(({ amountPaise }) => amountPaise),
    );
  const surplusPaise = incomePaise - spendPaise;

  const goalsWithCycle = input.goals.map((goal) => {
    const remainingPaise = max(0n, goal.targetPaise - goal.savedPaise);
    const contributedPaise = sum(
      (goal.contributions ?? [])
        .filter(({ contributedAt }) => inCycle(contributedAt))
        .map(({ amountPaise }) => amountPaise),
    );
    // A plan never reserves more than the goal still needed this cycle.
    const plannedPaise = min(
      goal.plannedPocketPaise ?? 0n,
      remainingPaise + contributedPaise,
    );
    return {
      ...goal,
      remainingPaise,
      contributedPaise,
      reservedPaise: max(plannedPaise, contributedPaise),
    };
  });
  const contributedPaise = sum(
    goalsWithCycle.map((goal) => goal.contributedPaise),
  );
  const reservedForGoalsPaise = sum(
    goalsWithCycle.map(({ reservedPaise }) => reservedPaise),
  );

  // Same order as the planner: priority, then the earliest deadline.
  const deadline = (goal: SummaryGoal) =>
    goal.targetDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
  let unallocatedPaise = max(0n, surplusPaise - contributedPaise);
  const goals = [...goalsWithCycle]
    .sort(
      (left, right) =>
        left.priority - right.priority ||
        deadline(left) - deadline(right) ||
        left.id.localeCompare(right.id),
    )
    .map((goal) => {
      const suggestedPaise = min(goal.remainingPaise, unallocatedPaise);
      unallocatedPaise -= suggestedPaise;
      return {
        id: goal.id,
        name: goal.name,
        targetPaise: goal.targetPaise,
        savedPaise: goal.savedPaise,
        progressPercent:
          goal.targetPaise > 0n
            ? Number((goal.savedPaise * 10_000n) / goal.targetPaise) / 100
            : 100,
        suggestedPaise,
      };
    });

  const today = new Date(`${getKolkataDate(input.now)}T00:00:00.000Z`);
  // Counts today, so the last day of a cycle still has one day left.
  const daysLeftInCycle = isCurrent
    ? Math.round((cycle.end.getTime() - today.getTime()) / DAY_MS)
    : 0;
  const spendablePaise = max(0n, surplusPaise - reservedForGoalsPaise);

  return {
    cycleKey: key,
    cycleLabel: formatCycleBounds(cycle),
    cycle,
    previousCycle,
    isCurrentCycle: isCurrent,
    spendPaise,
    previousSpendPaise,
    changePercent,
    byCategory,
    topBills: [...currentBills]
      .sort((left, right) =>
        left.sharePaise === right.sharePaise
          ? left.merchant.localeCompare(right.merchant)
          : left.sharePaise > right.sharePaise
            ? -1
            : 1,
      )
      .slice(0, 5)
      .map(({ id, merchant, billDate, sharePaise }) => ({
        id,
        merchant,
        billDate,
        amountPaise: sharePaise,
      })),
    owedToYou: [...(input.owedToYou ?? [])],
    owedByYou: [...(input.owedByYou ?? [])],
    goals,
    incomePaise,
    surplusPaise,
    contributedPaise,
    unallocatedPaise,
    daysLeftInCycle,
    reservedForGoalsPaise,
    safeToSpendPerDayPaise:
      daysLeftInCycle > 0 ? spendablePaise / BigInt(daysLeftInCycle) : 0n,
  };
}

/** The summary as JSON: paise become strings and cycle dates are inclusive. */
export function serializeSummary(summary: MonthEndSummary) {
  const day = (date: Date) => date.toISOString().slice(0, 10);
  const inclusive = ({ start, end }: BillCycleBounds) => ({
    start: day(start),
    end: day(new Date(end.getTime() - DAY_MS)),
  });
  const debts = (rows: readonly SummaryDebt[]) =>
    rows.map((row) => ({ ...row, amountPaise: row.amountPaise.toString() }));
  return {
    cycleKey: summary.cycleKey,
    cycleLabel: summary.cycleLabel,
    cycle: inclusive(summary.cycle),
    previousCycle: inclusive(summary.previousCycle),
    isCurrentCycle: summary.isCurrentCycle,
    spendPaise: summary.spendPaise.toString(),
    previousSpendPaise: summary.previousSpendPaise.toString(),
    changePercent: summary.changePercent,
    byCategory: summary.byCategory.map((row) => ({
      name: row.name,
      amountPaise: row.amountPaise.toString(),
      previousAmountPaise: row.previousAmountPaise.toString(),
    })),
    topBills: summary.topBills.map((bill) => ({
      ...bill,
      amountPaise: bill.amountPaise.toString(),
    })),
    owedToYou: debts(summary.owedToYou),
    owedByYou: debts(summary.owedByYou),
    goals: summary.goals.map((goal) => ({
      ...goal,
      targetPaise: goal.targetPaise.toString(),
      savedPaise: goal.savedPaise.toString(),
      suggestedPaise: goal.suggestedPaise.toString(),
    })),
    incomePaise: summary.incomePaise.toString(),
    surplusPaise: summary.surplusPaise.toString(),
    contributedPaise: summary.contributedPaise.toString(),
    unallocatedPaise: summary.unallocatedPaise.toString(),
    daysLeftInCycle: summary.daysLeftInCycle,
    reservedForGoalsPaise: summary.reservedForGoalsPaise.toString(),
    safeToSpendPerDayPaise: summary.safeToSpendPerDayPaise.toString(),
  };
}

export function formatChange(changePercent: number | null): string {
  if (changePercent === null) return "No spend last cycle";
  if (changePercent === 0) return "Same as last cycle";
  const direction = changePercent > 0 ? "Up" : "Down";
  return `${direction} ${Math.abs(changePercent).toFixed(1)}% vs last cycle`;
}
