import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { allocate } from "./money";

describe("allocate properties", () => {
  it("preserves the amount and keeps shares within one paisa", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 1000000000000n }),
        fc.integer({ min: 1, max: 100 }),
        (amount, parts) => {
          const result = allocate(amount, parts);
          const sum = result.reduce((total, part) => total + part, 0n);
          const lowest = result.reduce((a, b) => (a < b ? a : b));
          const highest = result.reduce((a, b) => (a > b ? a : b));

          expect(result).toHaveLength(parts);
          expect(sum).toBe(amount);
          expect(highest - lowest).toBeLessThanOrEqual(1n);
        },
      ),
    );
  });
});
