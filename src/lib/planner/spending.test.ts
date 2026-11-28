import { describe, expect, it } from "vitest";
import { aggregateCategorySpending, suggestCategoryTrims } from "./spending";

describe("savings spending nudges", () => {
  it("distributes each member's bill share by categorized item subtotal", () => {
    expect(
      aggregateCategorySpending([
        {
          sharePaise: 101n,
          items: [
            { categoryName: "Food", amountPaise: 1n },
            { categoryName: "Groceries", amountPaise: 1n },
            { categoryName: null, amountPaise: 1n },
          ],
        },
        {
          sharePaise: 50n,
          items: [{ categoryName: "Food", amountPaise: 100n }],
        },
      ]),
    ).toEqual([
      { categoryName: "Food", amountPaise: 84n },
      { categoryName: "Groceries", amountPaise: 34n },
      { categoryName: null, amountPaise: 33n },
    ]);
  });

  it("suggests the largest category trims needed and reports an uncovered gap", () => {
    expect(
      suggestCategoryTrims(
        [
          { categoryName: "Food", amountPaise: 3_000n },
          { categoryName: "Travel", amountPaise: 2_000n },
          { categoryName: null, amountPaise: 9_000n },
        ],
        4_000n,
      ),
    ).toEqual({
      trims: [
        { categoryName: "Food", amountPaise: 3_000n },
        { categoryName: "Travel", amountPaise: 1_000n },
      ],
      remainingGapPaise: 0n,
    });
    expect(suggestCategoryTrims([], 100n)).toEqual({
      trims: [],
      remainingGapPaise: 100n,
    });
  });
});
