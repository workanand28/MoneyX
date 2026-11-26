import { describe, expect, it } from "vitest";
import { splitBill, SplitError, type SplitBillInput } from "./split";

const members = [{ id: "alice" }, { id: "bob" }, { id: "rohan" }];

function input(overrides: Partial<SplitBillInput> = {}): SplitBillInput {
  return {
    members,
    payerId: "alice",
    mode: "equal",
    items: [{ id: "dinner", amountPaise: 100n, categoryId: null }],
    charges: [],
    ...overrides,
  };
}

describe("bill splitting", () => {
  it("splits equal shares with payer receiving a tied rounding paisa", () => {
    const result = splitBill(input());

    expect(result.shares).toEqual({ alice: 34n, bob: 33n, rohan: 33n });
    expect(result.totalPaise).toBe(100n);
  });

  it("assigns all rounding remainder to an eligible payer", () => {
    const result = splitBill(
      input({
        members: [
          { id: "alice" },
          { id: "bob" },
          { id: "rohan" },
          { id: "mia" },
        ],
        items: [{ id: "meal", amountPaise: 10n, categoryId: null }],
      }),
    );
    expect(result.shares).toEqual({
      alice: 4n,
      bob: 2n,
      rohan: 2n,
      mia: 2n,
    });
  });

  it("supports weighted shares and exact percentages", () => {
    expect(
      splitBill(
        input({
          mode: "by_shares",
          shares: { alice: 2, bob: 1, rohan: 1 },
          items: [{ id: "meal", amountPaise: 400n, categoryId: null }],
        }),
      ).shares,
    ).toEqual({ alice: 200n, bob: 100n, rohan: 100n });

    expect(
      splitBill(
        input({
          mode: "by_percentage",
          percentages: { alice: 40, bob: 30, rohan: 30 },
          items: [{ id: "rent", amountPaise: 101n, categoryId: null }],
        }),
      ).shares,
    ).toEqual({ alice: 41n, bob: 30n, rohan: 30n });
  });

  it("splits by assigned item recipients", () => {
    const result = splitBill(
      input({
        mode: "by_item",
        items: [
          { id: "food", amountPaise: 100n, categoryId: null },
          { id: "drink", amountPaise: 51n, categoryId: null },
        ],
        itemAssignments: [
          { itemId: "food", memberIds: ["alice", "bob"] },
          { itemId: "drink", memberIds: ["rohan"] },
        ],
      }),
    );

    expect(result.itemShares).toEqual({
      food: { alice: 50n, bob: 50n, rohan: 0n },
      drink: { alice: 0n, bob: 0n, rohan: 51n },
    });
    expect(result.shares).toEqual({ alice: 50n, bob: 50n, rohan: 51n });
  });

  it("enforces category exclusions and redistributes their shares", () => {
    const result = splitBill(
      input({
        items: [{ id: "beer", amountPaise: 100n, categoryId: "alcohol" }],
        categoryRules: [
          {
            categoryId: "alcohol",
            memberId: "rohan",
            mode: "exclude",
            ratio: 0,
          },
        ],
      }),
    );

    expect(result.shares).toEqual({ alice: 50n, bob: 50n, rohan: 0n });
  });

  it("uses fixed category ratios and preserves strict payer exclusion", () => {
    const result = splitBill(
      input({
        items: [{ id: "rent", amountPaise: 101n, categoryId: "rent" }],
        categoryRules: [
          { categoryId: "rent", memberId: "alice", mode: "ratio", ratio: 40 },
          { categoryId: "rent", memberId: "bob", mode: "ratio", ratio: 30 },
          { categoryId: "rent", memberId: "rohan", mode: "ratio", ratio: 30 },
        ],
      }),
    );
    expect(result.shares).toEqual({ alice: 41n, bob: 30n, rohan: 30n });

    const excludedPayer = splitBill(
      input({
        items: [{ id: "beer", amountPaise: 1n, categoryId: "alcohol" }],
        categoryRules: [
          {
            categoryId: "alcohol",
            memberId: "alice",
            mode: "exclude",
            ratio: 0,
          },
        ],
      }),
    );
    expect(excludedPayer.shares).toEqual({ alice: 0n, bob: 1n, rohan: 0n });
  });

  it("spreads positive and negative charges pro rata to item subtotals", () => {
    const result = splitBill(
      input({
        mode: "by_shares",
        shares: { alice: 2, bob: 1, rohan: 1 },
        items: [
          { id: "large", amountPaise: 200n, categoryId: null },
          { id: "small", amountPaise: 100n, categoryId: null },
        ],
        charges: [{ amountPaise: 30n }, { amountPaise: -15n }],
      }),
    );

    expect(result.chargeShares).toEqual([
      { alice: 16n, bob: 7n, rohan: 7n },
      { alice: -9n, bob: -3n, rohan: -3n },
    ]);
    expect(result.shares).toEqual({ alice: 157n, bob: 79n, rohan: 79n });
    expect(result.totalPaise).toBe(315n);
  });

  it("rejects incomplete weights, percentages, assignments, and excluded groups", () => {
    expect(() =>
      splitBill(input({ mode: "by_shares", shares: { alice: 1 } })),
    ).toThrow(SplitError);
    expect(() =>
      splitBill(
        input({
          mode: "by_percentage",
          percentages: { alice: 34, bob: 33, rohan: 32 },
        }),
      ),
    ).toThrow("Percentages must add up to 100.");
    expect(() =>
      splitBill(input({ mode: "by_item", itemAssignments: [] })),
    ).toThrow("Assign item dinner");
    expect(() =>
      splitBill(
        input({
          categoryRules: members.map(({ id }) => ({
            categoryId: "food",
            memberId: id,
            mode: "exclude" as const,
            ratio: 0,
          })),
          items: [{ id: "meal", amountPaise: 100n, categoryId: "food" }],
        }),
      ),
    ).toThrow("has no eligible members.");
  });
});
