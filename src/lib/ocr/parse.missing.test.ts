import { describe, expect, it } from "vitest";
import { parseBillLines } from "./parse";
import { validateBillTotals } from "./validate";

/** A ₹18,745.52 bill whose items add up to ₹17,812.52, plus the lines given. */
function parse(...lines: string[]) {
  return parseBillLines([
    "City Electronics",
    "Date: 28/11/2026",
    "Wall Shelf 12,812.52",
    "Desk Lamp 2 x 2,500.00 5,000.00",
    ...lines,
    "Grand Total 18,745.52",
  ]);
}

function isBalanced(draft: ReturnType<typeof parse>) {
  return validateBillTotals({ ...draft, ocrConfidence: 90 }).isBalanced;
}

describe("amounts that used to go missing", () => {
  it("is short by ₹933 when the line really is absent", () => {
    const draft = parse();
    const { differencePaise } = validateBillTotals({
      ...draft,
      ocrConfidence: 90,
    });
    expect(differencePaise).toBe(93_300n);
  });

  it.each([
    "Extension Cord 933/-",
    "Extension Cord 933.00/-",
    "Extension Cord ₹933.00 |",
    "Extension Cord 933.00 *",
    "Extension Cord 933.00 A",
    "Extension Cord 933.00 S",
    "Extension Cord 933.00 INR",
    "Extension Cord 933.00.",
  ])("reads an amount followed by a mark: %s", (line) => {
    const draft = parse(line);
    expect(draft.items.at(-1)).toEqual({
      name: "Extension Cord",
      qty: 1,
      unitPricePaise: 93_300n,
      amountPaise: 93_300n,
    });
    expect(isBalanced(draft)).toBe(true);
  });

  it.each(["Mobile Cover 933.00", "Phone Stand 933.00", "Table Fan 933.00"])(
    "keeps a product that starts like a header field: %s",
    (line) => {
      const draft = parse(line);
      expect(draft.items.at(-1)?.amountPaise).toBe(93_300n);
      expect(isBalanced(draft)).toBe(true);
    },
  );

  it.each([
    "Phone 9876543210",
    "Mobile: 98765 43210",
    "Mobile No 9876543210",
    "Phone: +91 9876543210",
    "Table 4",
    "Table No: 12",
    "Table: 933.00",
  ])("still skips a real header field: %s", (line) => {
    expect(parse(line).items).toHaveLength(2);
  });

  it.each([
    [["Extension Cord", "933.00"], 1, 93_300n],
    [["Extension Cord", "₹933"], 1, 93_300n],
    [["Extension Cord", "3 x 311.00 933.00"], 3, 31_100n],
    [["Extension Cord", "3 311.00 933.00"], 1, 93_300n],
  ] as const)("joins a name to the amount below it: %j", (lines, qty, unit) => {
    const draft = parse(...lines);
    expect(draft.items.at(-1)).toEqual({
      name: "Extension Cord",
      qty,
      unitPricePaise: unit,
      amountPaise: 93_300n,
    });
    expect(isBalanced(draft)).toBe(true);
  });

  it("joins a charge or total label to the amount below it", () => {
    const draft = parseBillLines([
      "City Electronics",
      "Wall Shelf 100.00",
      "CGST @ 9%",
      "9.00",
      "SGST 9%:",
      "₹9.00",
      "Grand Total",
      "118.00",
    ]);
    expect(draft.charges).toEqual([
      { kind: "cgst", amountPaise: 900n },
      { kind: "sgst", amountPaise: 900n },
    ]);
    expect(draft.totalPaise).toBe(11_800n);
    expect(draft.items).toHaveLength(1);
  });

  it.each([
    ["GST 933.00", "tax"],
    ["GST @ 5% 933.00", "tax"],
    ["Total Tax 933.00", "tax"],
    ["Tax (5%) 933.00", "tax"],
    ["VAT 933.00", "tax"],
    ["Cess 933.00", "tax"],
    ["Delivery Charges 933.00", "other"],
    ["Packing Charge 933.00", "other"],
    ["Platform Fee 933.00", "other"],
    ["Handling & Shipping Fees 933.00", "other"],
    ["Service Charges 933.00", "service_charge"],
    ["Rounded Off 933.00", "round_off"],
  ])("reads %s as a charge, not an item", (line, kind) => {
    const draft = parse(line);
    expect(draft.charges).toEqual([{ kind, amountPaise: 93_300n }]);
    expect(draft.items).toHaveLength(2);
    expect(draft.totalPaise).toBe(1_874_552n);
    expect(isBalanced(draft)).toBe(true);
  });
});

describe("lines that must not be counted", () => {
  it("does not add a tax summary on top of CGST and SGST", () => {
    const draft = parse(
      "CGST 466.50",
      "SGST 466.50",
      "Total GST 933.00",
      "Taxable Value 17,812.52",
      "GST included 933.00",
    );
    expect(draft.charges.map(({ kind }) => kind)).toEqual(["cgst", "sgst"]);
    expect(draft.items).toHaveLength(2);
    expect(isBalanced(draft)).toBe(true);
  });

  it("still counts cess and VAT beside CGST and SGST", () => {
    const draft = parse("CGST 400.00", "SGST 400.00", "Cess 133.00");
    expect(draft.charges.map(({ kind }) => kind)).toEqual([
      "cgst",
      "sgst",
      "tax",
    ]);
    expect(isBalanced(draft)).toBe(true);
  });

  it("does not pair a tax table's header with its numbers", () => {
    const draft = parse(
      "Taxable CGST SGST",
      "17,812.52 466.50 466.50",
      "100.00 2.50 2.50",
    );
    expect(draft.charges).toEqual([]);
    expect(draft.items).toHaveLength(2);
  });

  it("does not pair headers, pincodes or lines after the total", () => {
    const draft = parseBillLines([
      "City Electronics",
      "12 MG Road",
      "560001",
      "Item Qty Rate Amount",
      "1 100.00 100.00",
      "Sub Total",
      "100.00",
      "Total 100.00",
      "Thank you",
      "₹500.00",
    ]);
    // The unnamed row stays visible for review, but takes no header's name.
    expect(draft.items.map(({ name }) => name)).toEqual(["1 100.00"]);
    expect(draft.totalPaise).toBe(10_000n);
  });

  it("does not guess the sign of a credit mark or a trailing minus", () => {
    expect(parse("Returned Cord 933.00 Cr").items).toHaveLength(2);
    expect(parse("Returned Cord 933.00-").items).toHaveLength(2);
  });

  it("does not read letters or percentages as money", () => {
    expect(parse("Size S", "Offer 5%", "Is").items).toHaveLength(2);
    expect(parse("GST 5%").charges).toEqual([]);
  });

  it("keeps products that merely contain a charge word", () => {
    const draft = parse("Delivery Bag 500.00", "Taxi Toy 433.00");
    expect(draft.items.slice(2).map(({ name }) => name)).toEqual([
      "Delivery Bag",
      "Taxi Toy",
    ]);
    expect(isBalanced(draft)).toBe(true);
  });
});
