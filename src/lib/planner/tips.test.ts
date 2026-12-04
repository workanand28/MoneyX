import { describe, expect, it } from "vitest";
import {
  findHabits,
  formatDuration,
  suggestSavingsTips,
  type BillPurchases,
} from "./tips";

function bill(
  name: string,
  amountPaise: bigint,
  categoryName: string | null = "Dining",
  sharePaise = amountPaise,
): BillPurchases {
  return { sharePaise, items: [{ name, amountPaise, categoryName }] };
}

describe("findHabits", () => {
  it("finds repeat purchases, biggest spend first, ignoring one-offs", () => {
    expect(
      findHabits([
        bill("Campa", 4000n),
        bill("campa ", 4000n),
        bill("Chai", 2000n),
        bill("Chai", 2000n),
        bill("Chai", 2000n),
        bill("Headphones", 199900n, "Shopping"),
      ]),
    ).toEqual([
      { name: "Campa", times: 2, totalPaise: 8000n },
      { name: "Chai", times: 3, totalPaise: 6000n },
    ]);
  });

  it("counts the user's share, split across a bill's items", () => {
    const shared: BillPurchases = {
      sharePaise: 5000n,
      items: [
        { name: "Pizza", amountPaise: 8000n, categoryName: "Dining" },
        { name: "Coke", amountPaise: 2000n, categoryName: "Dining" },
      ],
    };
    expect(findHabits([shared, shared])).toEqual([
      { name: "Pizza", times: 2, totalPaise: 8000n },
      { name: "Coke", times: 2, totalPaise: 2000n },
    ]);
  });

  it("never suggests cutting bills, rent or medicine", () => {
    expect(
      findHabits([
        bill("Electricity", 90000n, "Bills"),
        bill("Electricity", 90000n, "Bills"),
        bill("Medicine", 30000n, "Health"),
        bill("Medicine", 30000n, "Health"),
      ]),
    ).toEqual([]);
  });

  it("never suggests cutting needs, whatever their category", () => {
    expect(
      findHabits([
        bill("Rent June", 1500000n, null),
        bill("Rent July", 1500000n, null),
        bill("Amul Milk 500ml", 3000n, "Groceries"),
        bill("amul milk 500ml", 3000n, "Groceries"),
        bill("Crocin tablets", 4000n, "My stuff"),
        bill("Crocin tablets", 4000n, "My stuff"),
        bill("Cook", 300000n, "Utilities"),
        bill("Cook", 300000n, "Utilities"),
        bill("Pens", 2000n, "School supplies"),
        bill("Pens", 2000n, "School supplies"),
      ]),
    ).toEqual([]);
  });

  it("still suggests treats that only sound like a need", () => {
    expect(
      findHabits([bill("Milkshake", 12000n), bill("Milkshake", 12000n)]).map(
        ({ name }) => name,
      ),
    ).toEqual(["Milkshake"]);
  });

  it("leaves out what a flat splits to run the home", () => {
    const flatBill: BillPurchases = {
      ...bill("Dishwash liquid", 18000n, "Groceries", 6000n),
      household: true,
    };
    expect(findHabits([flatBill, flatBill])).toEqual([]);
  });

  it("counts an item once per bill", () => {
    const twice: BillPurchases = {
      sharePaise: 200n,
      items: [
        { name: "Samosa", amountPaise: 100n, categoryName: null },
        { name: "Samosa", amountPaise: 100n, categoryName: null },
      ],
    };
    expect(findHabits([twice])).toEqual([]);
  });
});

describe("suggestSavingsTips", () => {
  const campaEveryOtherDay = {
    name: "Campa",
    times: 15,
    totalPaise: 15n * 4000n,
  };

  it("skips half of a weekly habit and says how much sooner the goal is", () => {
    const [tip] = suggestSavingsTips({
      habits: [campaEveryOtherDay],
      remainingPaise: 6999000n,
      monthlySavingPaise: 90000n,
    });
    // 15 in 30 days is about 4 a week; skipping 2 saves ₹40 × 2 × 30/7.
    expect(tip).toMatchObject({
      name: "Campa",
      per: "week",
      skip: 2,
      monthlySavingPaise: 34285n,
      monthsToFund: null,
    });
    expect(tip!.daysSooner).toBe(2333 - 1689);
  });

  it("says how long the cut alone takes when nothing is saved yet", () => {
    expect(
      suggestSavingsTips({
        habits: [{ name: "Movie", times: 2, totalPaise: 50000n }],
        remainingPaise: 100000n,
        monthlySavingPaise: 0n,
      }),
    ).toEqual([
      {
        name: "Movie",
        per: "month",
        skip: 1,
        monthlySavingPaise: 25000n,
        daysSooner: null,
        monthsToFund: 4,
      },
    ]);
  });

  it("gives nothing for a funded goal, and leaves out cuts too small to matter", () => {
    expect(
      suggestSavingsTips({
        habits: [campaEveryOtherDay],
        remainingPaise: 0n,
        monthlySavingPaise: 90000n,
      }),
    ).toEqual([]);
    expect(
      suggestSavingsTips({
        habits: [{ name: "Toffee", times: 2, totalPaise: 200n }],
        remainingPaise: 10000n,
        monthlySavingPaise: 90000n,
      }),
    ).toEqual([]);
  });

  it("keeps to the limit", () => {
    const habits = ["A", "B", "C", "D"].map((name) => ({
      name,
      times: 4,
      totalPaise: 40000n,
    }));
    expect(
      suggestSavingsTips({
        habits,
        remainingPaise: 6999000n,
        monthlySavingPaise: 90000n,
        limit: 2,
      }),
    ).toHaveLength(2);
  });
});

describe("formatDuration", () => {
  it("uses days, then weeks, then months", () => {
    expect(formatDuration(1)).toBe("1 day");
    expect(formatDuration(9)).toBe("9 days");
    expect(formatDuration(21)).toBe("3 weeks");
    expect(formatDuration(644)).toBe("21 months");
  });
});
