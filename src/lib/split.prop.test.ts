import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { splitBill, type SplitMode } from "./split";
import { allocate } from "./money";

const modes: SplitMode[] = ["equal", "by_item", "by_shares", "by_percentage"];

describe("bill split properties", () => {
  it("allocates every generated bill exactly with no negative member shares", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 8 }).chain((memberCount) =>
          fc.record({
            modeIndex: fc.integer({ min: 0, max: modes.length - 1 }),
            payerIndex: fc.integer({ min: 0, max: memberCount - 1 }),
            amounts: fc.array(fc.bigInt({ min: 1n, max: 1_000_000_000n }), {
              minLength: 1,
              maxLength: 5,
            }),
            weights: fc.array(fc.integer({ min: 1, max: 100 }), {
              minLength: memberCount,
              maxLength: memberCount,
            }),
            chargePaise: fc.bigInt({ min: 0n, max: 100_000n }),
          }),
        ),
        ({ modeIndex, payerIndex, amounts, weights, chargePaise }) => {
          const memberIds = weights.map((_, index) => `member-${index}`);
          const mode = modes[modeIndex]!;
          const items = amounts.map((amountPaise, index) => ({
            id: `item-${index}`,
            amountPaise,
            categoryId: null,
          }));
          const input = {
            members: memberIds.map((id) => ({ id })),
            payerId: memberIds[payerIndex]!,
            mode,
            items,
            charges: [{ amountPaise: chargePaise }],
            ...(mode === "by_shares"
              ? {
                  shares: Object.fromEntries(
                    memberIds.map((id, index) => [id, weights[index]!]),
                  ),
                }
              : {}),
            ...(mode === "by_percentage"
              ? {
                  percentages: Object.fromEntries(
                    memberIds.map((id, index) => [
                      id,
                      Number(allocate(100n, memberIds.length)[index]!),
                    ]),
                  ),
                }
              : {}),
            ...(mode === "by_item"
              ? {
                  itemAssignments: items.map((item, index) => ({
                    itemId: item.id,
                    memberIds: memberIds.filter(
                      (_, memberIndex) =>
                        memberIds.length === 1 ||
                        (memberIndex + index) % 2 === 0,
                    ),
                  })),
                }
              : {}),
          };
          const result = splitBill(input);
          const total = Object.values(result.shares).reduce(
            (sum, share) => sum + share,
            0n,
          );

          expect(total).toBe(result.totalPaise);
          expect(
            Object.values(result.shares).every((share) => share >= 0n),
          ).toBe(true);
          expect(result.totalPaise).toBe(
            amounts.reduce((sum, amount) => sum + amount, 0n) + chargePaise,
          );
        },
      ),
      { numRuns: 10_000 },
    );
  });
});
