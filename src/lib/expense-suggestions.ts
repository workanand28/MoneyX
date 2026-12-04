/**
 * Type-ahead for "What was it for?": the names of things this user has spent
 * on before, ranked by how often and how recently, then a short list of
 * everyday expenses for when their own history has nothing that matches.
 * Pure functions: the bills page builds the history and the form searches it
 * on the device, so suggestions also work offline.
 */

/** One name the user has spent on, as the bills page hands it to the form. */
export type ExpenseHistoryEntry = {
  name: string;
  /** Bills it appeared on. */
  uses: number;
  /** The latest of those bills' dates, as YYYY-MM-DD. */
  lastUsed: string;
};

export type ExpenseSuggestion = {
  name: string;
  /** Bills it appeared on; 0 for an everyday expense never used yet. */
  uses: number;
  fromHistory: boolean;
};

/** Everyday expenses, so a new account still gets useful suggestions. */
export const COMMON_EXPENSES = [
  "Auto fare",
  "Bike service",
  "Books",
  "Breakfast",
  "Bus ticket",
  "Cab fare",
  "Chai",
  "Clothes",
  "Coffee",
  "Cold drink",
  "Dinner",
  "Doctor visit",
  "Electricity bill",
  "Fruits",
  "Gas cylinder",
  "Gift",
  "Groceries",
  "Gym membership",
  "Haircut",
  "Internet bill",
  "Laundry",
  "Lunch",
  "Medicines",
  "Metro card recharge",
  "Milk",
  "Mobile recharge",
  "Movie tickets",
  "Parking",
  "Petrol",
  "Rent",
  "Snacks",
  "Stationery",
  "Streaming subscription",
  "Toiletries",
  "Train ticket",
  "Vegetables",
  "Water bill",
];

/** Lower case, accents and punctuation dropped, single spaces. */
export function normalizeExpenseName(name: string) {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Names worth suggesting: not blank, a single letter or only a number. */
function isUsefulName(key: string) {
  return key.length >= 2 && /\p{L}/u.test(key);
}

const DAY_MS = 86_400_000;

function daysBetween(from: string, to: string) {
  return Math.max(0, (Date.parse(to) - Date.parse(from)) / DAY_MS);
}

/**
 * How much an entry reflects what the user spends on now: more uses count,
 * with diminishing returns, and the weight halves every 30 days unused.
 * `latest` is the user's most recent activity, so a break from the app does
 * not age everything at once.
 */
export function usageScore(entry: ExpenseHistoryEntry, latest: string) {
  const frequency = 1 + Math.log2(Math.max(1, entry.uses));
  const recency =
    0.25 + 0.75 * 0.5 ** (daysBetween(entry.lastUsed, latest) / 30);
  return frequency * recency;
}

function latestUse(history: ExpenseHistoryEntry[]) {
  let latest = "";
  for (const { lastUsed } of history) if (lastUsed > latest) latest = lastUsed;
  return latest;
}

type HistoryBill = {
  merchant: string;
  billDate: string;
  items: { name: string }[];
};

/**
 * The user's own bills as suggestion entries: each merchant and item name,
 * counted once per bill, spelled as it was most recently entered. Keeps the
 * `limit` that matter most, so the page stays small for long histories.
 */
export function buildExpenseHistory(
  bills: HistoryBill[],
  limit = 200,
): ExpenseHistoryEntry[] {
  const byKey = new Map<string, ExpenseHistoryEntry>();
  for (const bill of bills) {
    const names = new Map<string, string>();
    for (const name of [bill.merchant, ...bill.items.map(({ name }) => name)]) {
      const trimmed = name.trim().replace(/\s+/g, " ");
      const key = normalizeExpenseName(trimmed);
      if (isUsefulName(key) && !names.has(key)) names.set(key, trimmed);
    }
    for (const [key, name] of names) {
      const entry = byKey.get(key);
      if (!entry) {
        byKey.set(key, { name, uses: 1, lastUsed: bill.billDate });
        continue;
      }
      entry.uses += 1;
      if (bill.billDate >= entry.lastUsed) {
        entry.lastUsed = bill.billDate;
        entry.name = name;
      }
    }
  }
  const entries = [...byKey.values()];
  const latest = latestUse(entries);
  return entries
    .sort((a, b) => usageScore(b, latest) - usageScore(a, latest))
    .slice(0, limit);
}

/** Adds one use, as saving an expense does, before the page next reloads. */
export function recordExpenseUse(
  history: ExpenseHistoryEntry[],
  name: string,
  date: string,
): ExpenseHistoryEntry[] {
  const trimmed = name.trim().replace(/\s+/g, " ");
  const key = normalizeExpenseName(trimmed);
  if (!isUsefulName(key)) return history;
  const existing = history.find(
    (entry) => normalizeExpenseName(entry.name) === key,
  );
  if (!existing) {
    return [{ name: trimmed, uses: 1, lastUsed: date }, ...history];
  }
  return history.map((entry) =>
    entry === existing
      ? {
          name: trimmed,
          uses: entry.uses + 1,
          lastUsed: date > entry.lastUsed ? date : entry.lastUsed,
        }
      : entry,
  );
}

/** True when `a` becomes `b` by at most one insertion, deletion or change. */
function withinOneEdit(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (a.length > b.length) i += 1;
    else if (a.length < b.length) j += 1;
    else {
      i += 1;
      j += 1;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/**
 * How well a name matches what was typed: 4 when the name starts with it,
 * 3 when every typed word starts a word of the name, 2 when it appears
 * inside the name, 1 when a word is one typo away ("trimer" for "trimmer"),
 * 0 when it does not match.
 */
export function matchRank(nameKey: string, queryKey: string) {
  if (!queryKey) return 0;
  if (nameKey.startsWith(queryKey)) return 4;
  const words = nameKey.split(" ");
  const typed = queryKey.split(" ");
  const everyWordStarts = typed.every((part) =>
    words.some((word) => word.startsWith(part)),
  );
  if (everyWordStarts) return 3;
  if (queryKey.length >= 3 && nameKey.includes(queryKey)) return 2;
  // Typos only on longer input, where one wrong letter is still a clear intent.
  const last = typed.at(-1) ?? "";
  if (last.length >= 4) {
    const fuzzy = words.some(
      (word) =>
        withinOneEdit(word.slice(0, last.length), last) ||
        withinOneEdit(word.slice(0, last.length + 1), last) ||
        withinOneEdit(word, last),
    );
    const restMatch = typed
      .slice(0, -1)
      .every((part) => words.some((word) => word.startsWith(part)));
    if (fuzzy && restMatch) return 1;
  }
  return 0;
}

/**
 * Suggestions for what has been typed so far. With nothing typed, the user's
 * most used names. Otherwise their own matches first, ranked by match then
 * by use, then everyday expenses that match. The exact text typed is left
 * out: it is already in the box.
 */
export function suggestExpenseNames(
  query: string,
  history: ExpenseHistoryEntry[],
  limit = 6,
): ExpenseSuggestion[] {
  const queryKey = normalizeExpenseName(query);
  const latest = latestUse(history);

  if (!queryKey) {
    return [...history]
      .sort((a, b) => usageScore(b, latest) - usageScore(a, latest))
      .slice(0, limit)
      .map(({ name, uses }) => ({ name, uses, fromHistory: true }));
  }

  const seen = new Set<string>([queryKey]);
  const ranked: (ExpenseSuggestion & { rank: number; score: number })[] = [];
  for (const entry of history) {
    const key = normalizeExpenseName(entry.name);
    if (seen.has(key)) continue;
    const rank = matchRank(key, queryKey);
    if (!rank) continue;
    seen.add(key);
    ranked.push({
      name: entry.name,
      uses: entry.uses,
      fromHistory: true,
      rank,
      score: usageScore(entry, latest),
    });
  }
  for (const name of COMMON_EXPENSES) {
    const key = normalizeExpenseName(name);
    if (seen.has(key)) continue;
    const rank = matchRank(key, queryKey);
    if (!rank) continue;
    seen.add(key);
    ranked.push({ name, uses: 0, fromHistory: false, rank, score: 0 });
  }

  // A close match beats a loose one; among close or among loose matches the
  // user's own come first, then the better match, then the more used.
  const strength = (rank: number) => (rank >= 3 ? 1 : 0);
  return ranked
    .sort(
      (a, b) =>
        strength(b.rank) - strength(a.rank) ||
        Number(b.fromHistory) - Number(a.fromHistory) ||
        b.rank - a.rank ||
        b.score - a.score ||
        a.name.length - b.name.length ||
        a.name.localeCompare(b.name),
    )
    .slice(0, limit)
    .map(({ name, uses, fromHistory }) => ({ name, uses, fromHistory }));
}
