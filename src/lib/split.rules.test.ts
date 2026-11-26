import { describe, expect, it } from "vitest";
import { splitBill } from "./split";

describe("category split rules", () => {
  it("excludes a member from alcohol and allocates tax pro rata", () => {
    const result = splitBill({
      members: [{ id: "alice" }, { id: "bob" }, { id: "rohan" }],
      payerId: "alice",
      mode: "equal",
      items: [
        { id: "meal", amountPaise: 9000n, categoryId: "dining" },
        { id: "beer", amountPaise: 9000n, categoryId: "alcohol" },
      ],
      charges: [{ amountPaise: 1200n }],
      categoryRules: [
        {
          categoryId: "alcohol",
          memberId: "rohan",
          mode: "exclude",
          ratio: 0,
        },
      ],
    });

    expect(result.itemShares.beer).toEqual({
      alice: 4500n,
      bob: 4500n,
      rohan: 0n,
    });
    expect(result.chargeShares[0]).toEqual({
      alice: 500n,
      bob: 500n,
      rohan: 200n,
    });
    expect(result.shares).toEqual({
      alice: 8000n,
      bob: 8000n,
      rohan: 3200n,
    });
    expect(
      Object.values(result.shares).reduce((sum, amount) => sum + amount, 0n),
    ).toBe(result.totalPaise);
  });

  it("rejects conflicting rules for one member and category", () => {
    expect(() =>
      splitBill({
        members: [{ id: "alice" }, { id: "bob" }],
        payerId: "alice",
        mode: "equal",
        items: [{ id: "beer", amountPaise: 100n, categoryId: "alcohol" }],
        charges: [],
        categoryRules: [
          {
            categoryId: "alcohol",
            memberId: "bob",
            mode: "exclude",
            ratio: 0,
          },
          {
            categoryId: "alcohol",
            memberId: "bob",
            mode: "ratio",
            ratio: 1,
          },
        ],
      }),
    ).toThrow("A member can have only one rule per category.");
  });
});
