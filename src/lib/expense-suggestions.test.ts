import { describe, expect, it } from "vitest";
import {
  buildExpenseHistory,
  matchRank,
  normalizeExpenseName,
  recordExpenseUse,
  suggestExpenseNames,
  type ExpenseHistoryEntry,
} from "./expense-suggestions";

const names = (query: string, history: ExpenseHistoryEntry[] = []) =>
  suggestExpenseNames(query, history).map(({ name }) => name);

describe("normalizeExpenseName", () => {
  it("ignores case, accents, punctuation and extra spaces", () => {
    expect(normalizeExpenseName("  Café   Mocha!! ")).toBe("cafe mocha");
    expect(normalizeExpenseName("Auto-fare")).toBe("auto fare");
  });
});

describe("matchRank", () => {
  it("ranks a prefix above a word start above a substring above a typo", () => {
    expect(matchRank("trimmer", "trim")).toBe(4);
    expect(matchRank("beard trimmer", "trim")).toBe(3);
    expect(matchRank("mobile recharge", "mob rech")).toBe(3);
    expect(matchRank("swimming", "imm")).toBe(2);
    expect(matchRank("beard trimmer", "trimer")).toBe(1);
    expect(matchRank("groceries", "grocreies")).toBe(0);
    expect(matchRank("groceries", "xyz")).toBe(0);
  });

  it("allows typos only once four letters are typed", () => {
    expect(matchRank("milk", "mlk")).toBe(0);
    expect(matchRank("petrol", "petrl")).toBe(1);
  });
});

describe("buildExpenseHistory", () => {
  const bills = [
    {
      merchant: "Chicken biryani",
      billDate: "2026-11-01",
      items: [{ name: "Chicken biryani" }],
    },
    {
      merchant: "chicken  BIRYANI",
      billDate: "2026-11-20",
      items: [{ name: "Chicken biryani" }],
    },
    {
      merchant: "Kirana Store",
      billDate: "2026-10-02",
      items: [{ name: "Atta" }, { name: "Dal" }, { name: "42" }, { name: "x" }],
    },
  ];

  it("counts each name once per bill, with its latest spelling and date", () => {
    const history = buildExpenseHistory(bills);
    expect(history[0]).toEqual({
      name: "chicken BIRYANI",
      uses: 2,
      lastUsed: "2026-11-20",
    });
    expect(history.map(({ name }) => name)).toEqual(
      expect.arrayContaining(["Kirana Store", "Atta", "Dal"]),
    );
  });

  it("drops numbers and single letters", () => {
    const history = buildExpenseHistory(bills).map(({ name }) => name);
    expect(history).not.toContain("42");
    expect(history).not.toContain("x");
  });

  it("keeps only the most used and recent names past the limit", () => {
    expect(buildExpenseHistory(bills, 1)).toHaveLength(1);
    expect(buildExpenseHistory(bills, 1)[0]!.uses).toBe(2);
  });
});

describe("suggestExpenseNames", () => {
  const history: ExpenseHistoryEntry[] = [
    { name: "Chicken biryani", uses: 8, lastUsed: "2026-11-30" },
    { name: "Chips", uses: 3, lastUsed: "2026-11-28" },
    { name: "Chikki", uses: 1, lastUsed: "2026-06-01" },
    { name: "Beard trimmer", uses: 1, lastUsed: "2026-11-02" },
  ];

  it("puts the user's own names first, most used first", () => {
    expect(names("chi", history)).toEqual([
      "Chicken biryani",
      "Chips",
      "Chikki",
    ]);
  });

  it("fills in with everyday expenses after the user's own", () => {
    expect(names("c", history).slice(0, 3)).toEqual([
      "Chicken biryani",
      "Chips",
      "Chikki",
    ]);
    expect(names("c", history)).toContain("Chai");
  });

  it("suggests from everyday expenses for a new account", () => {
    expect(names("pet")).toEqual(["Petrol"]);
    expect(names("mob rech")).toEqual(["Mobile recharge"]);
  });

  it("finds a word inside the name and forgives a typo", () => {
    expect(names("trim", history)).toEqual(["Beard trimmer"]);
    expect(names("trimer", history)).toEqual(["Beard trimmer"]);
  });

  it("lists the most used names before anything is typed", () => {
    expect(names("", history)).toEqual([
      "Chicken biryani",
      "Chips",
      "Beard trimmer",
      "Chikki",
    ]);
  });

  it("leaves out exactly what was typed", () => {
    expect(names("Chips", history)).not.toContain("Chips");
  });

  it("does not repeat a name the user has that is also an everyday one", () => {
    const mine = [{ name: "petrol", uses: 2, lastUsed: "2026-11-01" }];
    expect(suggestExpenseNames("pet", mine)).toEqual([
      { name: "petrol", uses: 2, fromHistory: true },
    ]);
  });

  it("caps the list", () => {
    expect(suggestExpenseNames("b", [], 4)).toHaveLength(4);
  });
});

describe("recordExpenseUse", () => {
  it("adds a new name and counts a repeat", () => {
    const once = recordExpenseUse([], "Momos", "2026-12-01");
    expect(once).toEqual([{ name: "Momos", uses: 1, lastUsed: "2026-12-01" }]);
    expect(recordExpenseUse(once, " momos ", "2026-12-02")).toEqual([
      { name: "momos", uses: 2, lastUsed: "2026-12-02" },
    ]);
  });

  it("ignores names not worth suggesting", () => {
    expect(recordExpenseUse([], "5", "2026-12-01")).toEqual([]);
  });
});
