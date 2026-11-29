import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  buildMonthEndSummary,
  collectPersonalDebts,
  formatChange,
  resolveSummaryCycle,
  serializeSummary,
  type SummaryBill,
} from "./summary";

// A seeded cycle: 1–30 Nov 2026 in India, seen on its last morning.
const now = new Date("2026-11-30T06:30:00.000Z");

function bill(
  id: string,
  billDate: string,
  sharePaise: bigint,
  items: [string | null, bigint][],
): SummaryBill {
  return {
    id,
    merchant: `Merchant ${id}`,
    billDate,
    sharePaise,
    items: items.map(([categoryName, amountPaise]) => ({
      categoryName,
      amountPaise,
    })),
  };
}

const bills = [
  bill("market", "2026-11-01", 3_000n, [
    ["Food", 1_000n],
    ["Home", 2_000n],
  ]),
  // A third of a ₹100 shared dinner, which does not divide evenly.
  bill("dinner", "2026-11-30", 3_334n, [
    ["Dining", 7_000n],
    ["Alcohol", 3_000n],
  ]),
  bill("noItems", "2026-11-12", 500n, []),
  bill("free", "2026-11-13", 0n, [[null, 900n]]),
  bill("previous", "2026-10-31", 1_000n, [["Food", 1_000n]]),
  bill("next", "2026-12-01", 9_999n, [["Food", 9_999n]]),
  bill("older", "2026-09-30", 9_999n, [["Food", 9_999n]]),
];

const seeded = {
  cycleDay: 1,
  now,
  bills,
  monthlyIncomePaise: 100_000n,
  goals: [],
};

const total = (amounts: readonly bigint[]) =>
  amounts.reduce((sum, amount) => sum + amount, 0n);

describe("month-end summary", () => {
  it("ties the cycle total to the user's shares and the categories to the total", () => {
    const summary = buildMonthEndSummary(seeded);
    expect(summary.spendPaise).toBe(3_000n + 3_334n + 500n);
    expect(summary.previousSpendPaise).toBe(1_000n);
    expect(
      Object.fromEntries(
        summary.byCategory.map(({ name, amountPaise }) => [name, amountPaise]),
      ),
    ).toEqual({
      Food: 1_000n,
      Home: 2_000n,
      Dining: 2_334n,
      Alcohol: 1_000n,
      Uncategorized: 500n,
    });
    expect(total(summary.byCategory.map((row) => row.amountPaise))).toBe(
      summary.spendPaise,
    );
    expect(
      total(summary.byCategory.map((row) => row.previousAmountPaise)),
    ).toBe(summary.previousSpendPaise);
  });

  it("keeps both totals tied for any bills", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            day: fc.integer({ min: 1, max: 30 }),
            sharePaise: fc.bigInt({ min: 0n, max: 10_000_000n }),
            items: fc.array(
              fc.tuple(
                fc.constantFrom("Food", "Home", null),
                fc.bigInt({ min: 0n, max: 1_000_000n }),
              ),
              { maxLength: 6 },
            ),
          }),
          { maxLength: 20 },
        ),
        (rows) => {
          const summary = buildMonthEndSummary({
            ...seeded,
            bills: rows.map(({ day, sharePaise, items }, index) =>
              bill(
                String(index),
                `2026-11-${String(day).padStart(2, "0")}`,
                sharePaise,
                items,
              ),
            ),
          });
          const shares = total(rows.map((row) => row.sharePaise));
          expect(summary.spendPaise).toBe(shares);
          expect(total(summary.byCategory.map((row) => row.amountPaise))).toBe(
            shares,
          );
        },
      ),
    );
  });

  it("compares cycles, ranks the top five bills and reports the surplus", () => {
    const summary = buildMonthEndSummary({
      ...seeded,
      bills: [
        ...bills,
        bill("a", "2026-11-05", 10n, []),
        bill("b", "2026-11-05", 10n, []),
        bill("c", "2026-11-05", 10n, []),
      ],
    });
    expect(summary.topBills.map(({ id }) => id)).toEqual([
      "dinner",
      "market",
      "noItems",
      "a",
      "b",
    ]);
    expect(summary.changePercent).toBe(586.4);
    expect(summary.surplusPaise).toBe(100_000n - 6_864n);
    expect(formatChange(summary.changePercent)).toBe("Up 586.4% vs last cycle");
    expect(formatChange(-5)).toBe("Down 5.0% vs last cycle");
    expect(formatChange(0)).toBe("Same as last cycle");
    expect(formatChange(null)).toBe("No spend last cycle");
  });

  it("shows a finished cycle, and never one that has not started", () => {
    const october = buildMonthEndSummary({ ...seeded, cycleKey: "2026-10" });
    expect(october).toMatchObject({
      cycleKey: "2026-10",
      cycleLabel: "1 Oct 2026 – 31 Oct 2026",
      isCurrentCycle: false,
      spendPaise: 1_000n,
      previousSpendPaise: 9_999n,
      daysLeftInCycle: 0,
      safeToSpendPerDayPaise: 0n,
    });
    expect(resolveSummaryCycle(1, now, "2027-01").key).toBe("2026-11");
  });

  it("counts extra income by its date in India", () => {
    const at = (receivedAt: string) => ({
      amountPaise: 100n,
      receivedAt: new Date(receivedAt),
    });
    const { incomePaise } = buildMonthEndSummary({
      ...seeded,
      extraIncome: [
        at("2026-10-31T18:29:00.000Z"), // 23:59 IST on 31 Oct: last cycle
        at("2026-10-31T18:31:00.000Z"), // 00:01 IST on 1 Nov
        at("2026-11-30T00:00:00.000Z"), // a date-only entry for 30 Nov
        at("2026-11-30T18:31:00.000Z"), // 00:01 IST on 1 Dec: next cycle
      ],
    });
    expect(incomePaise).toBe(100_200n);
  });

  it("splits the surplus by priority then deadline, without offering it twice", () => {
    const goal = { targetPaise: 50_000n, savedPaise: 10_000n, priority: 1 };
    const summary = buildMonthEndSummary({
      ...seeded,
      bills: [bill("x", "2026-11-02", 20_000n, [])],
      goals: [
        { ...goal, id: "low", name: "Low", priority: 2 },
        {
          ...goal,
          id: "later",
          name: "Later",
          targetDate: new Date("2027-06-01"),
        },
        {
          ...goal,
          id: "sooner",
          name: "Sooner",
          targetDate: new Date("2027-01-01"),
          contributions: [
            { amountPaise: 5_000n, contributedAt: new Date("2026-11-10") },
            { amountPaise: 7_000n, contributedAt: new Date("2026-10-10") },
          ],
        },
        { ...goal, id: "done", name: "Done", savedPaise: 60_000n, priority: 0 },
      ],
    });
    // ₹800 surplus − ₹50 already contributed = ₹750 to split.
    expect(summary.surplusPaise).toBe(80_000n);
    expect(summary.contributedPaise).toBe(5_000n);
    expect(
      summary.goals.map(({ id, suggestedPaise }) => [id, suggestedPaise]),
    ).toEqual([
      ["done", 0n],
      ["sooner", 40_000n],
      ["later", 35_000n],
      ["low", 0n],
    ]);
    expect(summary.unallocatedPaise).toBe(0n);
    expect(summary.goals[0]?.progressPercent).toBe(120);
  });

  it("sets planned savings aside before saying what is safe to spend", () => {
    const summary = buildMonthEndSummary({
      ...seeded,
      now: new Date("2026-11-21T06:30:00.000Z"),
      bills: [bill("x", "2026-11-02", 20_000n, [])],
      goals: [
        {
          id: "ps5",
          name: "PS5",
          targetPaise: 6_999_000n,
          savedPaise: 0n,
          priority: 1,
          plannedPocketPaise: 30_000n,
        },
        {
          id: "nearlyDone",
          name: "Nearly done",
          targetPaise: 10_000n,
          savedPaise: 9_000n,
          priority: 2,
          plannedPocketPaise: 30_000n,
        },
      ],
    });
    expect(summary.daysLeftInCycle).toBe(10);
    expect(summary.reservedForGoalsPaise).toBe(31_000n);
    expect(summary.safeToSpendPerDayPaise).toBe(4_900n);

    const overspent = buildMonthEndSummary({
      ...seeded,
      monthlyIncomePaise: 0n,
    });
    expect(overspent.surplusPaise).toBe(-6_834n);
    expect(overspent.daysLeftInCycle).toBe(1);
    expect(overspent.safeToSpendPerDayPaise).toBe(0n);
  });

  it("serializes to JSON with inclusive dates", () => {
    const json = serializeSummary(
      buildMonthEndSummary({
        ...seeded,
        owedToYou: [{ userId: "r", name: "Rohan", amountPaise: 45_000n }],
        goals: [
          { id: "g", name: "G", targetPaise: 10n, savedPaise: 1n, priority: 1 },
        ],
      }),
    );
    expect(JSON.parse(JSON.stringify(json))).toMatchObject({
      cycle: { start: "2026-11-01", end: "2026-11-30" },
      spendPaise: "6834",
      owedToYou: [{ name: "Rohan", amountPaise: "45000" }],
    });
  });
});

describe("collectPersonalDebts", () => {
  it("reports only transfers the user is part of", () => {
    const names = new Map([
      ["me", "Me"],
      ["rohan", "Rohan"],
      ["asha", "Asha"],
    ]);
    const debts = collectPersonalDebts("me", [
      {
        names,
        transfers: [
          { fromUserId: "rohan", toUserId: "asha", amountPaise: 90_000n },
          { fromUserId: "rohan", toUserId: "me", amountPaise: 40_000n },
        ],
      },
      {
        names,
        transfers: [
          { fromUserId: "rohan", toUserId: "me", amountPaise: 5_000n },
          { fromUserId: "me", toUserId: "asha", amountPaise: 100n },
          { fromUserId: "gone", toUserId: "me", amountPaise: 100n },
        ],
      },
    ]);
    expect(debts).toEqual({
      owedToYou: [
        { userId: "rohan", name: "Rohan", amountPaise: 45_000n },
        { userId: "gone", name: "Former member", amountPaise: 100n },
      ],
      owedByYou: [{ userId: "asha", name: "Asha", amountPaise: 100n }],
    });
  });
});
