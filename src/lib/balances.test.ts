import { describe, expect, it } from "vitest";
import { calculateGroupBalances, collectBalanceMemberIds } from "./balances";

describe("group balances", () => {
  it("nets bill shares against the amounts each member paid", () => {
    const result = calculateGroupBalances(
      [{ id: "alice" }, { id: "bob" }, { id: "rohan" }],
      [
        {
          payerId: "alice",
          totalPaise: 900n,
          shares: [
            { userId: "alice", sharePaise: 300n },
            { userId: "bob", sharePaise: 300n },
            { userId: "rohan", sharePaise: 300n },
          ],
        },
        {
          payerId: "bob",
          totalPaise: 300n,
          shares: [
            { userId: "alice", sharePaise: 100n },
            { userId: "bob", sharePaise: 100n },
            { userId: "rohan", sharePaise: 100n },
          ],
        },
      ],
    );

    expect(result.netPaise).toEqual({ alice: 500n, bob: -100n, rohan: -400n });
    expect(result.transfers).toEqual([
      { fromUserId: "rohan", toUserId: "alice", amountPaise: 400n },
      { fromUserId: "bob", toUserId: "alice", amountPaise: 100n },
    ]);
  });

  it("accounts only for confirmed settlements", () => {
    const result = calculateGroupBalances(
      [{ id: "alice" }, { id: "bob" }],
      [
        {
          payerId: "alice",
          totalPaise: 1000n,
          shares: [
            { userId: "alice", sharePaise: 400n },
            { userId: "bob", sharePaise: 600n },
          ],
        },
      ],
      [{ fromUserId: "bob", toUserId: "alice", amountPaise: 250n }],
    );

    expect(result.netPaise).toEqual({ alice: 350n, bob: -350n });
    expect(result.transfers).toEqual([
      { fromUserId: "bob", toUserId: "alice", amountPaise: 350n },
    ]);
  });

  it("uses the largest debtor and creditor for each greedy transfer", () => {
    const result = calculateGroupBalances(
      [{ id: "alice" }, { id: "bob" }, { id: "chris" }, { id: "dana" }],
      [
        {
          payerId: "alice",
          totalPaise: 1000n,
          shares: [
            { userId: "bob", sharePaise: 500n },
            { userId: "chris", sharePaise: 300n },
            { userId: "dana", sharePaise: 200n },
          ],
        },
        {
          payerId: "bob",
          totalPaise: 800n,
          shares: [
            { userId: "alice", sharePaise: 400n },
            { userId: "chris", sharePaise: 200n },
            { userId: "dana", sharePaise: 200n },
          ],
        },
      ],
    );

    expect(result.transfers).toEqual([
      { fromUserId: "chris", toUserId: "alice", amountPaise: 500n },
      { fromUserId: "dana", toUserId: "alice", amountPaise: 100n },
      { fromUserId: "dana", toUserId: "bob", amountPaise: 300n },
    ]);
  });

  it("rejects split data whose shares do not equal the bill total", () => {
    expect(() =>
      calculateGroupBalances(
        [{ id: "alice" }],
        [
          {
            payerId: "alice",
            totalPaise: 10n,
            shares: [{ userId: "alice", sharePaise: 9n }],
          },
        ],
      ),
    ).toThrow("A split's shares do not equal its bill total.");
  });
});

describe("invalid balances", () => {
  const members = [{ id: "a" }, { id: "b" }];
  const split = (changes = {}) => ({
    payerId: "a",
    totalPaise: 100n,
    shares: [{ userId: "b", sharePaise: 100n }],
    ...changes,
  });
  const settlement = (changes = {}) => ({
    fromUserId: "b",
    toUserId: "a",
    amountPaise: 100n,
    ...changes,
  });

  it.each([
    ["no members", [], []],
    ["a duplicate member", [{ id: "a" }, { id: "a" }], []],
    ["an unknown payer", members, [split({ payerId: "x" })]],
    ["a negative total", members, [split({ totalPaise: -1n })]],
    [
      "an unknown sharer",
      members,
      [split({ shares: [{ userId: "x", sharePaise: 100n }] })],
    ],
    [
      "a negative share",
      members,
      [split({ shares: [{ userId: "b", sharePaise: -1n }] })],
    ],
    [
      "shares that do not add up",
      members,
      [split({ shares: [{ userId: "b", sharePaise: 99n }] })],
    ],
  ])("rejects %s", (_name, invalidMembers, splits) => {
    expect(() => calculateGroupBalances(invalidMembers, splits)).toThrow();
  });

  it.each([
    ["an unknown sender", { fromUserId: "x" }],
    ["an unknown recipient", { toUserId: "x" }],
    ["one person on both sides", { toUserId: "b" }],
    ["no amount", { amountPaise: 0n }],
  ])("rejects a settlement with %s", (_name, changes) => {
    expect(() =>
      calculateGroupBalances(members, [split()], [settlement(changes)]),
    ).toThrow("settlement");
  });

  it("orders equal debts and credits by ID, and larger ones first", () => {
    const { transfers } = calculateGroupBalances(
      ["a", "b", "c", "d"].map((id) => ({ id })),
      [
        split({
          totalPaise: 300n,
          shares: [
            { userId: "c", sharePaise: 100n },
            { userId: "b", sharePaise: 100n },
            { userId: "d", sharePaise: 100n },
          ],
        }),
      ],
    );
    expect(transfers.map(({ fromUserId }) => fromUserId)).toEqual([
      "b",
      "c",
      "d",
    ]);
    const credits = calculateGroupBalances(
      ["a", "b", "c", "d", "e"].map((id) => ({ id })),
      [
        split({ payerId: "c", shares: [{ userId: "d", sharePaise: 100n }] }),
        split({ payerId: "b", shares: [{ userId: "d", sharePaise: 100n }] }),
        split({
          payerId: "a",
          totalPaise: 250n,
          shares: [{ userId: "e", sharePaise: 250n }],
        }),
      ],
    ).transfers;
    expect(credits).toEqual([
      { fromUserId: "e", toUserId: "a", amountPaise: 250n },
      { fromUserId: "d", toUserId: "b", amountPaise: 100n },
      { fromUserId: "d", toUserId: "c", amountPaise: 100n },
    ]);
  });

  it("orders debts and credits by size whichever way members are listed", () => {
    for (const ids of [
      ["a", "b", "c", "d"],
      ["d", "c", "b", "a"],
    ]) {
      const { transfers } = calculateGroupBalances(
        ids.map((id) => ({ id })),
        [
          split({
            payerId: "a",
            totalPaise: 300n,
            shares: [{ userId: "c", sharePaise: 300n }],
          }),
          split({ payerId: "b", shares: [{ userId: "d", sharePaise: 100n }] }),
        ],
      );
      expect(transfers).toEqual([
        { fromUserId: "c", toUserId: "a", amountPaise: 300n },
        { fromUserId: "d", toUserId: "b", amountPaise: 100n },
      ]);
    }
  });

  it("keeps former members who are still in a split or payment", () => {
    expect(
      collectBalanceMemberIds({
        members: [{ id: "a" }],
        splits: [
          split({ payerId: "b", shares: [{ userId: "c", sharePaise: 100n }] }),
        ],
        settlements: [settlement({ fromUserId: "d", toUserId: "e" })],
      }),
    ).toEqual(["a", "b", "c", "d", "e"].map((id) => ({ id })));
    expect(collectBalanceMemberIds({ members, splits: [] })).toEqual(members);
  });
});
