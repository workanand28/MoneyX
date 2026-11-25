import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { calculateGroupBalances } from "./balances";
import { splitBill } from "./split";

describe("group balance properties", () => {
  it("nets to zero and greedy transfers settle every generated balance", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 8 }).chain((memberCount) =>
          fc.record({
            payerIndex: fc.integer({ min: 0, max: memberCount - 1 }),
            totalPaise: fc.bigInt({ min: 0n, max: 1_000_000_000_000n }),
            weights: fc.array(fc.integer({ min: 1, max: 100 }), {
              minLength: memberCount,
              maxLength: memberCount,
            }),
          }),
        ),
        ({ payerIndex, totalPaise, weights }) => {
          const members = weights.map((_, index) => ({
            id: `member-${index}`,
          }));
          const shares = Object.fromEntries(
            members.map(({ id }, index) => [id, weights[index]!]),
          );
          const billSplit = splitBill({
            members,
            payerId: members[payerIndex]!.id,
            mode: "by_shares",
            items: [
              { id: "bill-item", amountPaise: totalPaise, categoryId: null },
            ],
            charges: [],
            shares,
          });
          const result = calculateGroupBalances(members, [
            {
              payerId: members[payerIndex]!.id,
              totalPaise,
              shares: Object.entries(billSplit.shares).map(
                ([userId, sharePaise]) => ({ userId, sharePaise }),
              ),
            },
          ]);

          expect(
            Object.values(result.netPaise).reduce(
              (sum, balance) => sum + balance,
              0n,
            ),
          ).toBe(0n);
          expect(result.transfers.length).toBeLessThanOrEqual(
            members.length - 1,
          );

          const settled = { ...result.netPaise };
          for (const transfer of result.transfers) {
            expect(transfer.amountPaise).toBeGreaterThan(0n);
            settled[transfer.fromUserId] =
              (settled[transfer.fromUserId] ?? 0n) + transfer.amountPaise;
            settled[transfer.toUserId] =
              (settled[transfer.toUserId] ?? 0n) - transfer.amountPaise;
          }
          expect(
            Object.values(settled).every((balance) => balance === 0n),
          ).toBe(true);
        },
      ),
      { numRuns: 10_000 },
    );
  });
});
