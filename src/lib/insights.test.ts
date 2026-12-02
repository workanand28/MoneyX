import { describe, expect, it } from "vitest";
import {
  buildPriceWatch,
  detectRecurring,
  financialYearOf,
  normalizeProductKey,
  summarizeGst,
  type InsightBill,
} from "./insights";

let seq = 0;
function bill(
  date: string,
  merchant: string,
  totalPaise: bigint,
  items: [
    name: string,
    unitPaise: bigint,
    qty?: number,
    category?: string,
  ][] = [],
  charges: [kind: string, paise: bigint][] = [],
): InsightBill {
  return {
    id: `b${seq++}`,
    merchant,
    billDate: new Date(`${date}T00:00:00.000Z`),
    totalPaise,
    items: items.map(([name, unit, qty = 1, category]) => ({
      name,
      qty,
      unitPricePaise: unit,
      amountPaise: unit * BigInt(qty),
      categoryName: category ?? null,
    })),
    charges: charges.map(([kind, amountPaise]) => ({ kind, amountPaise })),
  };
}

// 10:00 in Kolkata.
const at = (date: string) => new Date(`${date}T04:30:00.000Z`);

describe("normalizeProductKey", () => {
  it("treats spacing, case and punctuation as the same product", () => {
    expect(normalizeProductKey("Amul Butter 500 g!")).toBe("amul butter 500g");
    expect(normalizeProductKey("  amul  BUTTER 500g")).toBe("amul butter 500g");
  });
});

describe("buildPriceWatch", () => {
  it("tracks the price of an item bought on different days", () => {
    const watch = buildPriceWatch([
      bill("2026-03-01", "Kirana", 26500n, [["Amul Butter 500g", 26500n]]),
      bill("2026-06-01", "Kirana", 27500n, [["amul butter 500 g", 27500n]]),
      bill("2026-09-01", "DMart", 28500n, [["AMUL BUTTER 500G", 28500n]]),
    ]);
    expect(watch.items).toHaveLength(1);
    const [butter] = watch.items;
    expect(butter).toMatchObject({
      name: "AMUL BUTTER 500G",
      firstPaise: 26500n,
      latestPaise: 28500n,
      changePercent: 7.5,
      firstDate: "2026-03-01",
      latestDate: "2026-09-01",
    });
    expect(butter?.history).toHaveLength(3);
    expect(watch.basketChangePercent).toBe(7.54);
    // 7.5% over 184 days is about 15% a year.
    expect(watch.annualPercent).toBeGreaterThan(14);
    expect(watch.annualPercent).toBeLessThan(16);
  });

  it("ignores items seen once or only within two weeks", () => {
    const watch = buildPriceWatch([
      bill("2026-03-01", "A", 100n, [
        ["Milk 1L", 6000n],
        ["Bread", 4000n],
      ]),
      bill("2026-03-05", "A", 100n, [["Milk 1L", 6400n]]),
    ]);
    expect(watch.items).toEqual([]);
    expect(watch.basketChangePercent).toBeNull();
    expect(watch.annualPercent).toBeNull();
  });

  it("weights the basket by what you spend on each item", () => {
    const watch = buildPriceWatch([
      // Rice: +10%, and most of the spend.
      bill("2026-01-01", "A", 0n, [
        ["Rice 5kg", 50000n, 4],
        ["Salt", 2000n],
      ]),
      bill("2026-02-01", "A", 0n, [
        ["Rice 5kg", 55000n, 4],
        ["Salt", 3000n],
      ]),
    ]);
    // Salt moved 50% but weighs little; the basket sits near rice's 10%.
    expect(watch.items[0]?.name).toBe("Salt");
    expect(watch.basketChangePercent).toBeGreaterThan(10);
    expect(watch.basketChangePercent).toBeLessThan(12);
  });

  it("takes the lowest price of a day, so one bill's mistake does not move it", () => {
    const watch = buildPriceWatch([
      bill("2026-01-01", "A", 0n, [
        ["Eggs 6", 4200n],
        ["Eggs 6", 8400n],
      ]),
      bill("2026-02-01", "A", 0n, [["Eggs 6", 4200n]]),
    ]);
    expect(watch.items[0]?.changePercent).toBe(0);
  });

  it("reports price drops as negative", () => {
    const watch = buildPriceWatch([
      bill("2026-01-01", "A", 0n, [["Onion 1kg", 8000n]]),
      bill("2026-03-01", "A", 0n, [["Onion 1kg", 4000n]]),
    ]);
    expect(watch.items[0]?.changePercent).toBe(-50);
  });
});

describe("detectRecurring", () => {
  it("finds a monthly charge, its monthly cost and next date", () => {
    const radar = detectRecurring(
      [
        bill("2026-08-05", "Netflix", 64900n),
        bill("2026-09-05", "Netflix", 64900n),
        bill("2026-10-05", "Netflix", 64900n),
        bill("2026-11-05", "Netflix", 64900n),
      ],
      at("2026-12-01"),
    );
    expect(radar.items).toHaveLength(1);
    expect(radar.items[0]).toMatchObject({
      merchant: "Netflix",
      cadence: "monthly",
      intervalDays: 31,
      nextDate: "2026-12-06",
      dueInDays: 5,
      active: true,
      occurrences: 4,
      priceChangePercent: null,
    });
    // 649 × 30.44 / 31
    expect(radar.items[0]?.monthlyPaise).toBe(63727n);
    expect(radar.upcoming.map(({ merchant }) => merchant)).toEqual(["Netflix"]);
  });

  it("groups merchants whose names differ only by an order number", () => {
    const radar = detectRecurring(
      [
        bill("2026-10-01", "Milkbasket Order #88421", 4200n),
        bill("2026-10-08", "Milkbasket Order #90133", 4200n),
        bill("2026-10-15", "milkbasket order #91001", 4400n),
      ],
      at("2026-10-16"),
    );
    expect(radar.items).toHaveLength(1);
    expect(radar.items[0]).toMatchObject({ cadence: "weekly", occurrences: 3 });
    expect(radar.items[0]?.priceChangePercent).toBeCloseTo(4.7, 1);
  });

  it("ignores a shop visited at irregular times", () => {
    const radar = detectRecurring(
      [
        bill("2026-01-01", "Cafe", 30000n),
        bill("2026-01-03", "Cafe", 12000n),
        bill("2026-02-20", "Cafe", 45000n),
        bill("2026-02-21", "Cafe", 9000n),
      ],
      at("2026-03-01"),
    );
    expect(radar.items).toEqual([]);
  });

  it("needs a repeated amount when there are only two charges", () => {
    const radar = detectRecurring(
      [bill("2026-01-10", "Shop", 30000n), bill("2026-02-10", "Shop", 90000n)],
      at("2026-02-11"),
    );
    expect(radar.items).toEqual([]);
  });

  it("marks a charge that stopped as inactive and leaves it out of the total", () => {
    const radar = detectRecurring(
      [
        bill("2026-01-01", "Gym", 150000n),
        bill("2026-02-01", "Gym", 150000n),
        bill("2026-03-01", "Gym", 150000n),
      ],
      at("2026-06-01"),
    );
    expect(radar.items[0]?.active).toBe(false);
    expect(radar.monthlyPaise).toBe(0n);
    expect(radar.upcoming).toEqual([]);
  });

  it("leaves out a monthly shop whose basket differs each time", () => {
    const radar = detectRecurring(
      [
        bill("2026-06-01", "Star Bazaar", 120000n),
        bill("2026-07-01", "Star Bazaar", 210000n),
        bill("2026-08-01", "Star Bazaar", 90000n),
      ],
      at("2026-08-10"),
    );
    expect(radar.items).toEqual([]);
  });

  it("finds yearly renewals", () => {
    const radar = detectRecurring(
      [
        bill("2025-01-15", "Amazon Prime", 149900n),
        bill("2026-01-15", "Amazon Prime", 149900n),
      ],
      at("2026-12-01"),
    );
    expect(radar.items[0]).toMatchObject({
      cadence: "yearly",
      nextDate: "2027-01-15",
    });
  });
});

describe("summarizeGst", () => {
  it("knows the Indian financial year", () => {
    expect(financialYearOf("2026-03-31")).toEqual({
      label: "2025-26",
      from: "2025-04-01",
      to: "2026-04-01",
    });
    expect(financialYearOf("2026-04-01").label).toBe("2026-27");
  });

  it("adds up GST for the year and spreads it over categories by item cost", () => {
    const summary = summarizeGst(
      [
        bill(
          "2026-05-10",
          "Restaurant",
          105000n,
          [
            ["Paneer tikka", 60000n, 1, "Dining"],
            ["Beer", 40000n, 1, "Alcohol"],
          ],
          [
            ["cgst", 2500n],
            ["sgst", 2500n],
          ],
        ),
        bill(
          "2026-07-01",
          "Electronics",
          118000n,
          [["Headphones", 100000n, 1, "Shopping"]],
          [["igst", 18000n]],
        ),
        // Last financial year: not counted.
        bill("2026-03-30", "Old", 10500n, [], [["cgst", 500n]]),
        // No GST on it.
        bill("2026-06-01", "Kirana", 5000n, [["Rice", 5000n]]),
      ],
      at("2026-08-15"),
    );
    expect(summary.financialYear).toBe("2026-27");
    expect(summary.totalPaise).toBe(23000n);
    expect(summary.byKind).toEqual({ cgst: 2500n, sgst: 2500n, igst: 18000n });
    expect(summary.billsWithGst).toBe(2);
    expect(summary.billsInYear).toBe(3);
    expect(summary.byCategory).toEqual([
      { name: "Shopping", paise: 18000n },
      { name: "Dining", paise: 3000n },
      { name: "Alcohol", paise: 2000n },
    ]);
    // 23,000 on 200,000 of goods.
    expect(summary.effectiveRatePercent).toBe(11.5);
    expect(summary.byMonth.map(({ month }) => month)).toEqual([
      "2026-04",
      "2026-05",
      "2026-06",
      "2026-07",
      "2026-08",
    ]);
    expect(summary.byMonth[1]?.paise).toBe(5000n);
    expect(summary.byMonth[3]?.paise).toBe(18000n);
  });

  it("never loses a paisa when splitting across categories", () => {
    const summary = summarizeGst(
      [
        bill(
          "2026-05-10",
          "A",
          0n,
          [
            ["x", 100n, 1, "A"],
            ["y", 100n, 1, "B"],
            ["z", 100n, 1, "C"],
          ],
          [["cgst", 100n]],
        ),
      ],
      at("2026-05-11"),
    );
    const total = summary.byCategory.reduce(
      (sum, { paise }) => sum + paise,
      0n,
    );
    expect(total).toBe(100n);
  });

  it("is empty without bills", () => {
    const summary = summarizeGst([], at("2026-04-02"));
    expect(summary.totalPaise).toBe(0n);
    expect(summary.effectiveRatePercent).toBeNull();
    expect(summary.byMonth).toEqual([{ month: "2026-04", paise: 0n }]);
  });
});
