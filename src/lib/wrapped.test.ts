import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildMonthEndSummary, type SummaryBill } from "./summary";
import {
  buildWrapped,
  scoreVibe,
  vibeLabel,
  wrappedShareText,
} from "./wrapped";

function bill(
  id: string,
  billDate: string,
  sharePaise: bigint,
  category: string,
): SummaryBill {
  return {
    id,
    merchant: `Merchant ${id}`,
    billDate,
    sharePaise,
    items: [{ categoryName: category, amountPaise: sharePaise }],
  };
}

function wrap(
  bills: SummaryBill[],
  options: { now?: string; income?: bigint; today?: string } = {},
) {
  const now = new Date(options.now ?? "2026-11-10T06:30:00.000Z");
  const summary = buildMonthEndSummary({
    cycleDay: 1,
    now,
    bills,
    monthlyIncomePaise: options.income ?? 100_000_00n,
    goals: [],
  });
  return buildWrapped({
    summary,
    bills,
    today: options.today ?? "2026-11-10",
  });
}

describe("buildWrapped", () => {
  it("counts days up to today in the current cycle, with streaks", () => {
    const wrapped = wrap([
      bill("a", "2026-11-01", 500_00n, "Dining"),
      bill("b", "2026-11-02", 300_00n, "Dining"),
      bill("c", "2026-11-07", 200_00n, "Groceries"),
      // Tomorrow: not counted yet.
      bill("d", "2026-11-11", 900_00n, "Shopping"),
    ]);
    expect(wrapped.daysCounted).toBe(10);
    expect(wrapped.billCount).toBe(3);
    // 3–6 and 8–10 are free of spending.
    expect(wrapped.noSpendDays).toBe(7);
    expect(wrapped.longestNoSpendStreak).toBe(4);
    expect(wrapped.currentNoSpendStreak).toBe(3);
  });

  it("names the top category and its share", () => {
    const wrapped = wrap([
      bill("a", "2026-11-01", 600_00n, "Dining"),
      bill("b", "2026-11-03", 400_00n, "Groceries"),
    ]);
    expect(wrapped.topCategory).toEqual({
      name: "Dining",
      amountPaise: 600_00n,
      percent: 60,
    });
    expect(wrapped.persona.title).toBe("The saver");
  });

  it("picks a category persona when one category dominates", () => {
    const wrapped = wrap(
      [
        bill("a", "2026-11-01", 6_000_00n, "Dining"),
        bill("b", "2026-11-03", 1_000_00n, "Groceries"),
      ],
      { income: 10_000_00n },
    );
    expect(wrapped.savingsRatePercent).toBe(30);
    expect(wrapped.persona.title).toBe("The regular");
  });

  it("calls out overspending and an unknown category", () => {
    expect(
      wrap([bill("a", "2026-11-01", 2_000_00n, "Dining")], {
        income: 1_000_00n,
      }).persona.key,
    ).toBe("over-budget");
    expect(
      wrap([bill("a", "2026-11-01", 800_00n, "Pets")], {
        income: 1_000_00n,
      }).persona.title,
    ).toBe("Mostly pets");
  });

  it("shows ghost mode with no spending", () => {
    const wrapped = wrap([]);
    expect(wrapped.persona.key).toBe("fresh-start");
    expect(wrapped.noSpendDays).toBe(10);
    expect(wrapped.topCategory).toBeNull();
    expect(wrapped.biggestBill).toBeNull();
    expect(wrapped.busiestWeekday).toBeNull();
  });

  it("finds the busiest weekday and biggest bill", () => {
    const wrapped = wrap([
      // 2026-11-07 and 2026-11-14 are Saturdays.
      bill("a", "2026-11-07", 300_00n, "Dining"),
      bill("b", "2026-11-02", 400_00n, "Dining"),
      bill("c", "2026-11-09", 50_00n, "Dining"),
    ]);
    expect(wrapped.busiestWeekday).toEqual({
      name: "Monday",
      amountPaise: 450_00n,
    });
    expect(wrapped.biggestBill?.merchant).toBe("Merchant b");
  });

  it("counts every day of a past cycle", () => {
    const wrapped = wrap([bill("a", "2026-10-05", 100_00n, "Dining")], {
      now: "2026-10-20T06:30:00.000Z",
      today: "2026-12-03",
    });
    expect(wrapped.daysCounted).toBe(31);
    expect(wrapped.noSpendDays).toBe(30);
  });

  it("shares no amounts", () => {
    const text = wrappedShareText(
      wrap([bill("a", "2026-11-01", 1_234_00n, "Dining")]),
    );
    expect(text).toContain("Money score");
    expect(text).not.toMatch(/₹|1,234/);
  });
});

describe("scoreVibe", () => {
  it("stays within 0–100 and labels every score", () => {
    fc.assert(
      fc.property(
        fc.option(fc.integer({ min: -100, max: 100 }), { nil: null }),
        fc.integer({ min: 0, max: 31 }),
        fc.integer({ min: 0, max: 31 }),
        fc.option(fc.double({ min: -100, max: 10_000, noNaN: true }), {
          nil: null,
        }),
        (savingsRatePercent, a, b, changePercent) => {
          const score = scoreVibe({
            savingsRatePercent,
            noSpendDays: Math.min(a, b),
            daysCounted: Math.max(a, b),
            changePercent,
          });
          expect(score).toBeGreaterThanOrEqual(0);
          expect(score).toBeLessThanOrEqual(100);
          expect(vibeLabel(score)).toBeTruthy();
        },
      ),
    );
  });

  it("rewards saving, rest days and spending less", () => {
    expect(
      scoreVibe({
        savingsRatePercent: 60,
        noSpendDays: 12,
        daysCounted: 30,
        changePercent: -40,
      }),
    ).toBe(100);
    expect(
      scoreVibe({
        savingsRatePercent: -20,
        noSpendDays: 0,
        daysCounted: 30,
        changePercent: 80,
      }),
    ).toBe(0);
  });
});
