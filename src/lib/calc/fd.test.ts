import { describe, expect, it } from "vitest";
import { calculateFdInterestPaise } from "../instruments";

describe("fixed-deposit calculator", () => {
  it("uses simple interest for a 180-day ₹5,000 deposit at 5.65%", () => {
    expect(calculateFdInterestPaise(500_000n, 565, 180)).toBe(13_931n);
  });

  it("matches quarterly compounding for a one-year ₹5,000 deposit", () => {
    expect(calculateFdInterestPaise(500_000n, 565, 365)).toBe(28_853n);
  });
});
