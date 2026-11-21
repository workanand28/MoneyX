import { describe, expect, it } from "vitest";
import {
  addCalendarDays,
  formatCycleBounds,
  getBillCycleRange,
  getBillMonthKey,
  getCurrentBillCycleBounds,
  getCycleBounds,
  getCycleKey,
  getKolkataDate,
  isDateInCycle,
  shiftCycleKey,
  getKolkataCycleInstantBounds,
} from "./cycle";

describe("bill cycle grouping", () => {
  it("uses the profile cycle day across month boundaries", () => {
    expect(getBillCycleRange("2026-11-28", 15).key).toBe("2026-11-15");
    expect(getBillCycleRange("2026-11-14", 15).key).toBe("2026-10-15");
  });

  it("handles year boundaries and validates the profile cycle", () => {
    expect(getBillCycleRange("2026-01-05", 10).key).toBe("2025-12-10");
    expect(() => getBillCycleRange("2026-02-30", 10)).toThrow(RangeError);
    expect(getBillCycleRange("2026-02-10", 31).key).toBe("2026-01-31");
    expect(getBillCycleRange("2026-03-31", 31).key).toBe("2026-03-31");
    expect(getBillCycleRange("2026-04-30", 31).key).toBe("2026-04-30");
    expect(() => getBillCycleRange("2026-02-10", 32)).toThrow(RangeError);
  });

  it("bounds a month's cycle across the year end", () => {
    expect(getCycleBounds("2026-12", 15)).toEqual({
      start: new Date("2026-12-15T00:00:00.000Z"),
      end: new Date("2027-01-15T00:00:00.000Z"),
    });
  });

  it("uses the last day of short months for cycle day 31", () => {
    expect(getCycleBounds("2026-02", 31)).toEqual({
      start: new Date("2026-02-28T00:00:00.000Z"),
      end: new Date("2026-03-31T00:00:00.000Z"),
    });
    expect(
      getKolkataCycleInstantBounds(getCycleBounds("2026-02", 31), 31),
    ).toEqual({
      start: new Date("2026-02-27T18:30:00.000Z"),
      end: new Date("2026-03-30T18:30:00.000Z"),
    });
    expect(
      getCurrentBillCycleBounds(31, new Date("2026-02-28T19:00:00.000Z")),
    ).toEqual({
      start: new Date("2026-02-28T00:00:00.000Z"),
      end: new Date("2026-03-31T00:00:00.000Z"),
    });
  });

  it.each([
    // 23:59 IST is 18:29 UTC, and 00:01 IST is 18:31 UTC the day before.
    ["2026-01-31T18:29:00.000Z", 1, "2026-01"],
    ["2026-01-31T18:31:00.000Z", 1, "2026-02"],
    ["2026-02-27T18:29:00.000Z", 31, "2026-01"],
    ["2026-02-27T18:31:00.000Z", 31, "2026-02"],
    ["2026-12-31T18:31:00.000Z", 1, "2027-01"],
  ])("puts a bill made at %s in the right cycle (day %i)", (at, day, key) => {
    const instant = new Date(at);
    const bounds = getCurrentBillCycleBounds(day, instant);
    expect(getCycleKey(bounds)).toBe(key);
    const billDate = getKolkataDate(instant);
    expect(isDateInCycle(billDate, bounds)).toBe(true);
    expect(getBillCycleRange(billDate, day).key.slice(0, 7)).toBe(key);
  });

  it("starts the cycle on 29 February in a leap year", () => {
    expect(getCycleBounds("2028-02", 31).start).toEqual(
      new Date("2028-02-29T00:00:00.000Z"),
    );
  });

  it("covers every day of a year exactly once with cycle day 31", () => {
    for (let date = "2026-01-01"; date < "2027-01-01";) {
      const day = date;
      const key = getBillCycleRange(day, 31).key.slice(0, 7);
      const matches = [-1, 0, 1].filter((offset) =>
        isDateInCycle(day, getCycleBounds(shiftCycleKey(key, offset), 31)),
      );
      expect(matches).toEqual([0]);
      date = addCalendarDays(day, 1);
    }
  });

  it("names, shifts and validates cycles", () => {
    expect(shiftCycleKey("2026-01", -1)).toBe("2025-12");
    expect(shiftCycleKey("2026-12", 1)).toBe("2027-01");
    expect(formatCycleBounds(getCycleBounds("2026-11", 1))).toBe(
      "1 Nov 2026 – 30 Nov 2026",
    );
    expect(() => getKolkataDate(new Date("invalid"))).toThrow(RangeError);
    expect(() => getCycleBounds("2026-13", 1)).toThrow(RangeError);
  });

  it("groups date-only bills by their UTC calendar month", () => {
    expect(getBillMonthKey(new Date("2026-01-01T00:00:00.000Z"))).toBe(
      "2026-01",
    );
    expect(() => getBillMonthKey(new Date("invalid"))).toThrow(RangeError);
  });
});
