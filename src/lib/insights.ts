/**
 * Insights that only itemised bills make possible: what the same items cost
 * you over time, which spending repeats on a schedule, and how much GST the
 * bills carried. Pure functions over bills, so they are tested without a
 * database; `insights-data.ts` loads the bills.
 */
import { addCalendarDays, getKolkataDate } from "./cycle";
import type { Paise } from "./money";

export type InsightBill = {
  id: string;
  merchant: string;
  /** Midnight UTC of the bill's calendar date, as stored. */
  billDate: Date;
  totalPaise: Paise;
  items: readonly {
    name: string;
    qty: number;
    unitPricePaise: Paise;
    amountPaise: Paise;
    categoryName: string | null;
  }[];
  charges: readonly { kind: string; amountPaise: Paise }[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** "Amul Butter 500g!" and "amul  butter 500 g" read as the same product. */
export function normalizeProductKey(name: string): string {
  return name
    .normalize("NFKC")
    .toLocaleLowerCase("en-IN")
    .replace(/(\d)\s+(g|gm|kg|ml|l|ltr|pc|pcs)\b/g, "$1$2")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const dateOf = (bill: InsightBill) => bill.billDate.toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS,
  );

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function medianPaise(values: readonly Paise[]): Paise {
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2n;
}

/** Percent change with one decimal, from integer paise. */
function percentChange(from: Paise, to: Paise): number {
  if (from === 0n) return 0;
  return Number(((to - from) * 1000n) / from) / 10;
}

// ---------------------------------------------------------------------------
// Personal inflation
// ---------------------------------------------------------------------------

export type PriceChange = {
  key: string;
  /** The name as last written on a bill. */
  name: string;
  firstDate: string;
  firstPaise: Paise;
  latestDate: string;
  latestPaise: Paise;
  changePercent: number;
  /** Each purchase, oldest first, for a sparkline. */
  history: { date: string; unitPricePaise: Paise; merchant: string }[];
  /** What you spent on it in all, to weigh it in your basket. */
  spentPaise: Paise;
};

export type PriceWatch = {
  items: PriceChange[];
  /**
   * How much more the same basket costs now than when you first bought each
   * item, weighted by what you spend on each; null without enough repeats.
   */
  basketChangePercent: number | null;
  /** The same, per year, once the history is long enough to say. */
  annualPercent: number | null;
  trackedItems: number;
};

/** An item must be bought at least this far apart to count as a trend. */
export const MIN_PRICE_SPAN_DAYS = 14;
const MIN_ANNUALISE_DAYS = 60;

/** The unit price of a day: the lowest, so a bulk pack does not look cheap. */
function dailyPrices(
  bills: readonly InsightBill[],
): Map<string, Map<string, { paise: Paise; merchant: string; name: string }>> {
  const byItem = new Map<
    string,
    Map<string, { paise: Paise; merchant: string; name: string }>
  >();
  for (const bill of bills) {
    const date = dateOf(bill);
    for (const item of bill.items) {
      const key = normalizeProductKey(item.name);
      // Too short to identify a product, or a free line.
      if (key.length < 3 || item.unitPricePaise <= 0n) continue;
      let days = byItem.get(key);
      if (!days) byItem.set(key, (days = new Map()));
      const seen = days.get(date);
      if (!seen || item.unitPricePaise < seen.paise) {
        days.set(date, {
          paise: item.unitPricePaise,
          merchant: bill.merchant,
          name: item.name.trim(),
        });
      }
    }
  }
  return byItem;
}

export function buildPriceWatch(bills: readonly InsightBill[]): PriceWatch {
  const spent = new Map<string, Paise>();
  for (const bill of bills) {
    for (const item of bill.items) {
      const key = normalizeProductKey(item.name);
      spent.set(key, (spent.get(key) ?? 0n) + item.amountPaise);
    }
  }

  const items: PriceChange[] = [];
  for (const [key, days] of dailyPrices(bills)) {
    if (days.size < 2) continue;
    const history = [...days.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, { paise, merchant }]) => ({
        date,
        unitPricePaise: paise,
        merchant,
      }));
    const first = history[0]!;
    const latest = history.at(-1)!;
    if (daysBetween(first.date, latest.date) < MIN_PRICE_SPAN_DAYS) continue;
    items.push({
      key,
      name: days.get(latest.date)!.name,
      firstDate: first.date,
      firstPaise: first.unitPricePaise,
      latestDate: latest.date,
      latestPaise: latest.unitPricePaise,
      changePercent: percentChange(first.unitPricePaise, latest.unitPricePaise),
      history,
      spentPaise: spent.get(key) ?? 0n,
    });
  }

  // Biggest moves first; a tie goes to what you spend more on.
  items.sort(
    (a, b) =>
      Math.abs(b.changePercent) - Math.abs(a.changePercent) ||
      Number(b.spentPaise - a.spentPaise),
  );

  // Weighted by spend, in basis points to stay in integers.
  let weight = 0n;
  let weighted = 0n;
  let spanWeighted = 0n;
  for (const item of items) {
    if (item.firstPaise === 0n) continue;
    const bps =
      ((item.latestPaise - item.firstPaise) * 10_000n) / item.firstPaise;
    weighted += bps * item.spentPaise;
    spanWeighted +=
      BigInt(daysBetween(item.firstDate, item.latestDate)) * item.spentPaise;
    weight += item.spentPaise;
  }
  const basketChangePercent =
    weight > 0n ? Number(weighted / weight) / 100 : null;
  const spanDays = weight > 0n ? Number(spanWeighted / weight) : 0;
  const annualPercent =
    basketChangePercent !== null && spanDays >= MIN_ANNUALISE_DAYS
      ? Math.round(
          ((1 + basketChangePercent / 100) ** (365 / spanDays) - 1) * 1000,
        ) / 10
      : null;

  return {
    items,
    basketChangePercent,
    annualPercent,
    trackedItems: items.length,
  };
}

// ---------------------------------------------------------------------------
// Repeat spending
// ---------------------------------------------------------------------------

export type Cadence = "weekly" | "monthly" | "quarterly" | "yearly" | "regular";

export type RecurringSpend = {
  key: string;
  merchant: string;
  cadence: Cadence;
  intervalDays: number;
  /** The usual amount; the latest when it changed. */
  typicalPaise: Paise;
  latestPaise: Paise;
  /** The latest charge compared with the usual one, when it moved. */
  priceChangePercent: number | null;
  monthlyPaise: Paise;
  occurrences: number;
  lastDate: string;
  nextDate: string;
  /** Negative once the next charge is late. */
  dueInDays: number;
  /** Late by more than half a cycle: probably cancelled. */
  active: boolean;
};

export type RecurringRadar = {
  items: RecurringSpend[];
  monthlyPaise: Paise;
  yearlyPaise: Paise;
  /** Active charges due in the next week, soonest first. */
  upcoming: RecurringSpend[];
};

function cadenceOf(days: number): Cadence | null {
  if (days >= 6 && days <= 8) return "weekly";
  if (days >= 26 && days <= 35) return "monthly";
  if (days >= 84 && days <= 98) return "quarterly";
  if (days >= 350 && days <= 380) return "yearly";
  if (days >= 5 && days <= 400) return "regular";
  return null;
}

const merchantKey = (merchant: string) =>
  normalizeProductKey(merchant)
    // "Swiggy Order #8842" and "Swiggy Order #9120" are the same merchant.
    .replace(/\b(order|invoice|bill|txn|ref)\b.*$/, "")
    .replace(/\b\d{3,}\b/g, "")
    .trim();

/** Every interval within this share of the usual one counts as on time. */
const INTERVAL_TOLERANCE = 0.25;
/** Earlier charges within this share of their usual amount are one charge. */
const AMOUNT_TOLERANCE = 0.05;
/** The latest charge may move this far: a price rise, still the same plan. */
const LATEST_TOLERANCE = 0.5;

/** How far `paise` is from `base`, as a share of it. */
const drift = (paise: Paise, base: Paise) =>
  base > 0n
    ? Number(((paise > base ? paise - base : base - paise) * 1000n) / base) /
      1000
    : Infinity;

export function detectRecurring(
  bills: readonly InsightBill[],
  now: Date,
): RecurringRadar {
  const today = getKolkataDate(now);
  const byMerchant = new Map<string, InsightBill[]>();
  for (const bill of bills) {
    const key = merchantKey(bill.merchant);
    if (key.length < 2) continue;
    let list = byMerchant.get(key);
    if (!list) byMerchant.set(key, (list = []));
    list.push(bill);
  }

  const items: RecurringSpend[] = [];
  for (const [key, list] of byMerchant) {
    // One charge a day: two bills the same day are one visit.
    const days = new Map<string, Paise>();
    for (const bill of list) {
      const date = dateOf(bill);
      days.set(date, (days.get(date) ?? 0n) + bill.totalPaise);
    }
    const charges = [...days.entries()].sort(([a], [b]) => a.localeCompare(b));
    if (charges.length < 2) continue;

    const intervals = charges
      .slice(1)
      .map(([date], i) => daysBetween(charges[i]![0], date));
    const intervalDays = Math.round(median(intervals));
    const cadence = cadenceOf(intervalDays);
    if (!cadence) continue;
    const onSchedule = intervals.every(
      (days) =>
        Math.abs(days - intervalDays) <= intervalDays * INTERVAL_TOLERANCE + 1,
    );
    if (!onSchedule) continue;

    // A charge repeats its amount, and may rise once; a shop visited monthly
    // for different baskets is shopping, not a subscription.
    const amounts = charges.map(([, paise]) => paise);
    const earlier = amounts.slice(0, -1);
    const typicalPaise = medianPaise(earlier);
    const latest = amounts.at(-1)!;
    const steady =
      earlier.every(
        (paise) => drift(paise, typicalPaise) <= AMOUNT_TOLERANCE,
      ) &&
      drift(latest, typicalPaise) <=
        (charges.length === 2 ? AMOUNT_TOLERANCE : LATEST_TOLERANCE);
    if (!steady) continue;
    // Two charges a "regular" number of days apart could be chance.
    if (charges.length === 2 && cadence === "regular") continue;

    const [lastDate, latestPaise] = charges.at(-1)!;
    const nextDate = addCalendarDays(lastDate, intervalDays);
    const dueInDays = daysBetween(today, nextDate);
    const previousPaise = charges.at(-2)![1];
    items.push({
      key,
      merchant: list.at(-1)!.merchant.trim(),
      cadence,
      intervalDays,
      typicalPaise,
      latestPaise,
      priceChangePercent:
        latestPaise !== previousPaise
          ? percentChange(previousPaise, latestPaise)
          : null,
      // A 30.44-day month, in integers.
      monthlyPaise: (latestPaise * 3044n) / BigInt(intervalDays * 100),
      occurrences: charges.length,
      lastDate,
      nextDate,
      dueInDays,
      active: -dueInDays <= intervalDays / 2,
    });
  }

  items.sort((a, b) =>
    a.active !== b.active
      ? a.active
        ? -1
        : 1
      : Number(b.monthlyPaise - a.monthlyPaise),
  );
  const monthlyPaise = items
    .filter(({ active }) => active)
    .reduce((total, { monthlyPaise }) => total + monthlyPaise, 0n);
  return {
    items,
    monthlyPaise,
    yearlyPaise: (monthlyPaise * 1218n) / 100n,
    upcoming: items
      .filter(
        ({ active, dueInDays }) => active && dueInDays >= 0 && dueInDays <= 7,
      )
      .sort((a, b) => a.dueInDays - b.dueInDays),
  };
}

// ---------------------------------------------------------------------------
// GST
// ---------------------------------------------------------------------------

export const GST_KINDS = ["cgst", "sgst", "igst"] as const;
type GstKind = (typeof GST_KINDS)[number];

export type GstSummary = {
  /** Indian financial year, April to March, e.g. "2026-27". */
  financialYear: string;
  from: string;
  /** Exclusive. */
  to: string;
  totalPaise: Paise;
  byKind: Record<GstKind, Paise>;
  /** GST as a share of what the goods and services cost before it. */
  effectiveRatePercent: number | null;
  byCategory: { name: string; paise: Paise }[];
  /** One entry per month of the year so far, April first. */
  byMonth: { month: string; paise: Paise }[];
  billsWithGst: number;
  billsInYear: number;
};

export function financialYearOf(date: string) {
  const year = Number(date.slice(0, 4));
  const start = Number(date.slice(5, 7)) >= 4 ? year : year - 1;
  return {
    label: `${start}-${String((start + 1) % 100).padStart(2, "0")}`,
    from: `${start}-04-01`,
    to: `${start + 1}-04-01`,
  };
}

/** Splits `total` across weights in proportion, the remainder to the largest. */
function apportion(total: Paise, weights: readonly Paise[]): Paise[] {
  const sum = weights.reduce((a, b) => a + b, 0n);
  if (sum <= 0n) return weights.map((_, i) => (i === 0 ? total : 0n));
  const parts = weights.map((weight) => (total * weight) / sum);
  const remainder = total - parts.reduce((a, b) => a + b, 0n);
  let largest = 0;
  weights.forEach((weight, i) => {
    if (weight > weights[largest]!) largest = i;
  });
  parts[largest]! += remainder;
  return parts;
}

export function summarizeGst(
  bills: readonly InsightBill[],
  now: Date,
): GstSummary {
  const { label, from, to } = financialYearOf(getKolkataDate(now));
  const byKind: Record<GstKind, Paise> = { cgst: 0n, sgst: 0n, igst: 0n };
  const byCategory = new Map<string, Paise>();
  const byMonth = new Map<string, Paise>();
  let totalPaise = 0n;
  let goodsPaise = 0n;
  let billsWithGst = 0;
  let billsInYear = 0;

  // Every month from April to this one, so a quiet month shows as zero.
  const today = getKolkataDate(now);
  for (let month = from.slice(0, 7); month <= today.slice(0, 7);) {
    byMonth.set(month, 0n);
    const [y, m] = month.split("-").map(Number) as [number, number];
    month = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  }

  for (const bill of bills) {
    const date = dateOf(bill);
    if (date < from || date >= to) continue;
    billsInYear++;
    let billGst = 0n;
    for (const charge of bill.charges) {
      if (!(GST_KINDS as readonly string[]).includes(charge.kind)) continue;
      byKind[charge.kind as GstKind] += charge.amountPaise;
      billGst += charge.amountPaise;
    }
    if (billGst <= 0n) continue;
    billsWithGst++;
    totalPaise += billGst;
    goodsPaise += bill.totalPaise - billGst;
    const month = date.slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0n) + billGst);

    // The bill's GST falls on its items in proportion to what each cost.
    const shares = apportion(
      billGst,
      bill.items.map(({ amountPaise }) =>
        amountPaise > 0n ? amountPaise : 0n,
      ),
    );
    bill.items.forEach((item, i) => {
      const name = item.categoryName ?? "Uncategorised";
      byCategory.set(name, (byCategory.get(name) ?? 0n) + shares[i]!);
    });
    if (!bill.items.length) {
      byCategory.set(
        "Uncategorised",
        (byCategory.get("Uncategorised") ?? 0n) + billGst,
      );
    }
  }

  return {
    financialYear: label,
    from,
    to,
    totalPaise,
    byKind,
    effectiveRatePercent:
      goodsPaise > 0n ? Number((totalPaise * 1000n) / goodsPaise) / 10 : null,
    byCategory: [...byCategory.entries()]
      .map(([name, paise]) => ({ name, paise }))
      .filter(({ paise }) => paise > 0n)
      .sort((a, b) => Number(b.paise - a.paise)),
    byMonth: [...byMonth.entries()].map(([month, paise]) => ({ month, paise })),
    billsWithGst,
    billsInYear,
  };
}

/**
 * The bills these insights read. 400 days covers the whole financial year and
 * a yearly charge's previous renewal.
 */
export function insightWindowStart(now: Date): Date {
  return new Date(
    `${addCalendarDays(getKolkataDate(now), -400)}T00:00:00.000Z`,
  );
}
