import { describe, expect, it } from "vitest";
import { findStaleRates } from "../src/lib/instruments";

describe("rates freshness check", () => {
  it("flags rates older than 60 days, but not a rate exactly 60 days old", () => {
    expect(
      findStaleRates(
        [
          { id: "fresh", asOf: "2026-10-01" },
          { id: "stale", asOf: "2026-09-30" },
          { id: "unknown", asOf: "2025-01-01", rateBps: null },
        ],
        new Date("2026-11-30T00:00:00.000Z"),
      ),
    ).toEqual([{ id: "stale", ageDays: 61 }]);
  });
});
