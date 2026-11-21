import { describe, expect, it } from "vitest";
import { add, allocate, formatRupees, parseRupees } from "./money";

describe("money helpers", () => {
  it("parses rupees into paise", () => {
    expect(parseRupees("₹1,234.50")).toBe(123450n);
  });

  it("formats paise as Indian rupees", () => {
    expect(formatRupees(6999000n)).toBe("₹69,990");
    expect(formatRupees(123450n)).toBe("₹1,234.50");
    expect(formatRupees(900719925474099301n)).toBe(
      "₹9,00,71,99,25,47,40,993.01",
    );
  });

  it("adds paise without converting through floating point", () => {
    expect(add(123450n, 6999000n)).toBe(7122450n);
  });

  it("allocates the largest remainder fairly", () => {
    expect(allocate(100n, 3)).toEqual([34n, 33n, 33n]);
  });

  it.each(["₹1.234", "-₹1.00", "1,23,4", ""])(
    "rejects malformed or negative amounts: %s",
    (input) => {
      expect(() => parseRupees(input)).toThrow();
    },
  );

  it("rejects negative allocation amounts and invalid part counts", () => {
    expect(() => allocate(-1n, 2)).toThrow("Amount cannot be negative");
    expect(() => allocate(1n, 0)).toThrow(
      "Parts must be a positive safe integer",
    );
    expect(() => allocate(1n, 1.5)).toThrow(
      "Parts must be a positive safe integer",
    );
  });
});
