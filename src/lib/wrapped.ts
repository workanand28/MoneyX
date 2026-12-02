import { addCalendarDays, isDateInCycle } from "@/lib/cycle";
import type { MonthEndSummary, SummaryBill } from "@/lib/summary";

/**
 * MoneyX Wrapped: a story-style recap of one bill cycle. Pure, so the same
 * numbers show on the page and in tests.
 */

export type Persona = {
  key: string;
  title: string;
  tagline: string;
};

export type Wrapped = {
  cycleKey: string;
  cycleLabel: string;
  isCurrentCycle: boolean;
  spendPaise: bigint;
  previousSpendPaise: bigint;
  changePercent: number | null;
  incomePaise: bigint;
  surplusPaise: bigint;
  /** Share of income kept, -100..100, rounded; null without income. */
  savingsRatePercent: number | null;
  daysCounted: number;
  averagePerDayPaise: bigint;
  noSpendDays: number;
  longestNoSpendStreak: number;
  /** Ends on the last counted day; 0 if that day had spending. */
  currentNoSpendStreak: number;
  billCount: number;
  topCategory: { name: string; amountPaise: bigint; percent: number } | null;
  biggestBill: {
    merchant: string;
    amountPaise: bigint;
    billDate: string;
  } | null;
  busiestWeekday: { name: string; amountPaise: bigint } | null;
  persona: Persona;
  vibeScore: number;
  vibeLabel: string;
};

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const CATEGORY_PERSONAS: Record<string, Omit<Persona, "key">> = {
  Dining: {
    title: "The regular",
    tagline: "Eating out took the biggest share this cycle.",
  },
  Groceries: {
    title: "The home cook",
    tagline: "Most of your money went into the kitchen.",
  },
  Shopping: {
    title: "The shopper",
    tagline: "Shopping led your spending this cycle.",
  },
  Transport: {
    title: "The commuter",
    tagline: "Getting around cost you the most.",
  },
  Entertainment: {
    title: "The weekender",
    tagline: "Going out and staying entertained came first.",
  },
  Alcohol: {
    title: "The host",
    tagline: "Nights out led your spending.",
  },
  Health: {
    title: "Health first",
    tagline: "You put the most into looking after yourself.",
  },
  Housing: {
    title: "The homemaker",
    tagline: "Your home took the biggest share.",
  },
  Bills: {
    title: "On top of it",
    tagline: "Bills and utilities took the biggest share.",
  },
};

function percentOf(part: bigint, whole: bigint): number {
  if (whole === 0n) return 0;
  return Math.round(Number((part * 10_000n) / whole) / 100);
}

function choosePersona(input: {
  spendPaise: bigint;
  savingsRatePercent: number | null;
  topCategory: Wrapped["topCategory"];
}): Persona {
  if (input.spendPaise === 0n) {
    return {
      key: "fresh-start",
      title: "A clean slate",
      tagline: "Nothing spent in this cycle yet.",
    };
  }
  if (input.savingsRatePercent !== null && input.savingsRatePercent < 0) {
    return {
      key: "over-budget",
      title: "Over budget",
      tagline: "You spent more than came in. Next cycle starts fresh.",
    };
  }
  if (input.savingsRatePercent !== null && input.savingsRatePercent >= 50) {
    return {
      key: "saver",
      title: "The saver",
      tagline: "You kept at least half of what came in.",
    };
  }
  if (input.topCategory && input.topCategory.percent >= 40) {
    const known = CATEGORY_PERSONAS[input.topCategory.name];
    return known
      ? { key: `category-${input.topCategory.name.toLowerCase()}`, ...known }
      : {
          key: "focused",
          title: `Mostly ${input.topCategory.name.toLowerCase()}`,
          tagline: `${input.topCategory.percent}% of your spending went to one category.`,
        };
  }
  return {
    key: "balanced",
    title: "Well balanced",
    tagline: "No single category took over your spending.",
  };
}

/**
 * 0–100: up to 50 for the savings rate (50% kept or more is full marks), up to
 * 30 for the share of no-spend days (a third of days is full marks), and up to
 * 20 for spending less than last cycle.
 */
export function scoreVibe(input: {
  savingsRatePercent: number | null;
  noSpendDays: number;
  daysCounted: number;
  changePercent: number | null;
}): number {
  const savings =
    input.savingsRatePercent === null
      ? 25
      : Math.max(0, Math.min(50, input.savingsRatePercent));
  const restRatio =
    input.daysCounted === 0 ? 0 : input.noSpendDays / input.daysCounted;
  const rest = Math.min(30, Math.round(restRatio * 90));
  const trend =
    input.changePercent === null
      ? 10
      : Math.max(0, Math.min(20, Math.round(10 - input.changePercent / 2)));
  return Math.max(0, Math.min(100, Math.round(savings + rest + trend)));
}

export function vibeLabel(score: number): string {
  if (score >= 85) return "Excellent";
  if (score >= 70) return "On track";
  if (score >= 50) return "Fair";
  if (score >= 30) return "Needs attention";
  return "Off track";
}

export function buildWrapped(input: {
  summary: MonthEndSummary;
  bills: readonly SummaryBill[];
  /** Today's YYYY-MM-DD in India. */
  today: string;
}): Wrapped {
  const { summary, today } = input;
  const cycleStart = summary.cycle.start.toISOString().slice(0, 10);
  const cycleEnd = summary.cycle.end.toISOString().slice(0, 10);
  // A past cycle counts every day; the current one counts up to today.
  const lastDay =
    today < cycleEnd && today >= cycleStart
      ? today
      : addCalendarDays(cycleEnd, -1);

  const bills = input.bills.filter(
    (bill) =>
      isDateInCycle(bill.billDate, summary.cycle) && bill.billDate <= lastDay,
  );
  const byDay = new Map<string, bigint>();
  const byWeekday = new Map<number, bigint>();
  for (const bill of bills) {
    if (bill.sharePaise <= 0n) continue;
    byDay.set(
      bill.billDate,
      (byDay.get(bill.billDate) ?? 0n) + bill.sharePaise,
    );
    const weekday = new Date(`${bill.billDate}T00:00:00.000Z`).getUTCDay();
    byWeekday.set(weekday, (byWeekday.get(weekday) ?? 0n) + bill.sharePaise);
  }

  let daysCounted = 0;
  let noSpendDays = 0;
  let streak = 0;
  let longestNoSpendStreak = 0;
  for (let day = cycleStart; day <= lastDay; day = addCalendarDays(day, 1)) {
    daysCounted += 1;
    if (byDay.has(day)) {
      streak = 0;
    } else {
      noSpendDays += 1;
      streak += 1;
      longestNoSpendStreak = Math.max(longestNoSpendStreak, streak);
    }
  }

  const spendPaise = summary.spendPaise;
  const incomePaise = summary.incomePaise;
  const savingsRatePercent =
    incomePaise > 0n
      ? Math.max(
          -100,
          Math.min(100, percentOf(summary.surplusPaise, incomePaise)),
        )
      : null;

  const top = summary.byCategory.find(({ amountPaise }) => amountPaise > 0n);
  const topCategory = top
    ? {
        name: top.name,
        amountPaise: top.amountPaise,
        percent: percentOf(top.amountPaise, spendPaise),
      }
    : null;

  const biggest = summary.topBills[0];
  let busiestWeekday: Wrapped["busiestWeekday"] = null;
  for (const [weekday, amountPaise] of byWeekday) {
    if (
      !busiestWeekday ||
      amountPaise > busiestWeekday.amountPaise ||
      (amountPaise === busiestWeekday.amountPaise &&
        WEEKDAYS.indexOf(busiestWeekday.name) > weekday)
    ) {
      busiestWeekday = { name: WEEKDAYS[weekday]!, amountPaise };
    }
  }

  const vibeScore = scoreVibe({
    savingsRatePercent,
    noSpendDays,
    daysCounted,
    changePercent: summary.changePercent,
  });

  return {
    cycleKey: summary.cycleKey,
    cycleLabel: summary.cycleLabel,
    isCurrentCycle: summary.isCurrentCycle,
    spendPaise,
    previousSpendPaise: summary.previousSpendPaise,
    changePercent: summary.changePercent,
    incomePaise,
    surplusPaise: summary.surplusPaise,
    savingsRatePercent,
    daysCounted,
    averagePerDayPaise:
      daysCounted === 0 ? 0n : spendPaise / BigInt(daysCounted),
    noSpendDays,
    longestNoSpendStreak,
    currentNoSpendStreak: streak,
    billCount: bills.length,
    topCategory,
    biggestBill: biggest
      ? {
          merchant: biggest.merchant,
          amountPaise: biggest.amountPaise,
          billDate: biggest.billDate,
        }
      : null,
    busiestWeekday,
    persona: choosePersona({ spendPaise, savingsRatePercent, topCategory }),
    vibeScore,
    vibeLabel: vibeLabel(vibeScore),
  };
}

/** Text for sharing: no amounts, so it is safe to post. */
export function wrappedShareText(wrapped: Wrapped): string {
  return [
    `My MoneyX Wrapped, ${wrapped.cycleLabel}`,
    `${wrapped.persona.title}. Money score ${wrapped.vibeScore}/100 (${wrapped.vibeLabel}).`,
    `${wrapped.noSpendDays} no-spend days, longest streak ${wrapped.longestNoSpendStreak}.`,
  ].join("\n");
}
