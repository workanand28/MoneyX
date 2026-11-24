import { describe, expect, it } from "vitest";
import { parseBillLines } from "./parse";
import { validateBillTotals } from "./validate";

describe("bill total validation", () => {
  const baseDraft = {
    items: [{ amountPaise: 10000n }, { amountPaise: 2500n }],
    charges: [{ amountPaise: 500n }, { amountPaise: -100n }],
    totalPaise: 12900n,
    ocrConfidence: 84.4,
  };

  it("adds item and charge amounts, accepting a difference of exactly ₹1", () => {
    expect(validateBillTotals(baseDraft)).toEqual({
      calculatedTotalPaise: 12900n,
      differencePaise: 0n,
      isBalanced: true,
      confidenceScore: 84,
    });
    expect(
      validateBillTotals({ ...baseDraft, totalPaise: 13000n }).isBalanced,
    ).toBe(true);
    expect(
      validateBillTotals({ ...baseDraft, totalPaise: 12800n }).isBalanced,
    ).toBe(true);
    expect(
      validateBillTotals({ ...baseDraft, totalPaise: 13001n }).isBalanced,
    ).toBe(false);
  });

  it("keeps incomplete or missing totals unbalanced and clamps confidence", () => {
    expect(
      validateBillTotals({
        ...baseDraft,
        items: [{ amountPaise: null }],
        ocrConfidence: 120,
      }),
    ).toMatchObject({
      calculatedTotalPaise: null,
      differencePaise: null,
      isBalanced: false,
      confidenceScore: 100,
    });
    expect(
      validateBillTotals({
        ...baseDraft,
        totalPaise: null,
        ocrConfidence: Number.NaN,
      }),
    ).toMatchObject({
      differencePaise: null,
      isBalanced: false,
      confidenceScore: 0,
    });
  });

  it("validates parsed round-off and positive or negative discount lines", () => {
    const draft = parseBillLines([
      "Cafe Mocha",
      "Snack 100.00",
      "Discount 5.00",
      "Discount -2.00",
      "Round-off 0.50",
      "Grand Total 93.50",
    ]);

    expect(draft.charges).toEqual([
      { kind: "discount", amountPaise: -500n },
      { kind: "discount", amountPaise: -200n },
      { kind: "round_off", amountPaise: 50n },
    ]);
    expect(
      validateBillTotals({
        items: draft.items,
        charges: draft.charges,
        totalPaise: draft.totalPaise,
        ocrConfidence: 90,
      }),
    ).toMatchObject({
      calculatedTotalPaise: 9350n,
      differencePaise: 0n,
      isBalanced: true,
    });
  });
});
