import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  groupFindFirst: vi.fn(),
  billFindFirst: vi.fn(),
  billSplitFindUnique: vi.fn(),
  billSplitUpsert: vi.fn(),
  shareDeleteMany: vi.fn(),
  shareCreateMany: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    group: { findFirst: mocks.groupFindFirst },
    bill: { findFirst: mocks.billFindFirst },
    $transaction: mocks.transaction,
  },
}));

import { POST } from "./groups/[groupId]/split/route";

function post(groupId: string, body: unknown) {
  return POST(
    new Request(`http://localhost/api/groups/${groupId}/split`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ groupId }) },
  );
}

describe("POST /api/groups/[groupId]/split", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "alice" } });
    mocks.groupFindFirst.mockResolvedValue({
      id: "group-1",
      members: [
        { id: "member-1", userId: "alice" },
        { id: "member-2", userId: "bob" },
        { id: "member-3", userId: "rohan" },
      ],
      rules: [],
    });
    mocks.billFindFirst.mockResolvedValue({
      id: "bill-1",
      totalPaise: 100n,
      items: [{ id: "item-1", amountPaise: 100n, categoryId: null }],
      charges: [],
    });
    mocks.billSplitFindUnique.mockResolvedValue(null);
    mocks.billSplitUpsert.mockResolvedValue({ id: "split-1" });
    mocks.shareDeleteMany.mockResolvedValue({ count: 0 });
    mocks.shareCreateMany.mockResolvedValue({ count: 3 });
    mocks.transaction.mockImplementation(async (operation) =>
      operation({
        billSplit: {
          findUnique: mocks.billSplitFindUnique,
          upsert: mocks.billSplitUpsert,
        },
        share: {
          deleteMany: mocks.shareDeleteMany,
          createMany: mocks.shareCreateMany,
        },
      }),
    );
  });

  it("denies non-members and bills the caller does not own", async () => {
    mocks.groupFindFirst.mockResolvedValueOnce(null);
    const nonMember = await post("group-1", {
      billId: "bill-1",
      mode: "equal",
    });
    expect(nonMember.status).toBe(403);

    mocks.billFindFirst.mockResolvedValueOnce(null);
    const otherOwnerBill = await post("group-1", {
      billId: "bill-2",
      mode: "equal",
    });
    expect(otherOwnerBill.status).toBe(404);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("calculates shares on the server and replaces stored share rows", async () => {
    const response = await post("group-1", {
      billId: "bill-1",
      mode: "equal",
      shares: { alice: 1000, bob: 0, rohan: 0 },
    });
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.data.shares).toEqual({
      alice: "34",
      bob: "33",
      rohan: "33",
    });
    expect(mocks.billSplitUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { billId: "bill-1" },
        create: {
          billId: "bill-1",
          groupId: "group-1",
          payerId: "alice",
          mode: "equal",
        },
      }),
    );
    expect(mocks.shareCreateMany).toHaveBeenCalledWith({
      data: [
        {
          billId: "bill-1",
          userId: "alice",
          splitId: "split-1",
          sharePaise: 34n,
        },
        {
          billId: "bill-1",
          userId: "bob",
          splitId: "split-1",
          sharePaise: 33n,
        },
        {
          billId: "bill-1",
          userId: "rohan",
          splitId: "split-1",
          sharePaise: 33n,
        },
      ],
    });
  });

  it("spreads a saved rounding difference of up to ₹1 across members", async () => {
    mocks.billFindFirst.mockResolvedValueOnce({
      id: "bill-1",
      totalPaise: 400n,
      items: [{ id: "item-1", amountPaise: 310n, categoryId: null }],
      charges: [],
    });
    const response = await post("group-1", { billId: "bill-1", mode: "equal" });
    const { data } = await response.json();

    expect(response.status).toBe(200);
    const shares = Object.values(data.shares as Record<string, string>);
    expect(shares.reduce((sum, share) => sum + BigInt(share), 0n)).toBe(400n);
  });

  it("rejects a stored bill that is more than ₹1 off its total", async () => {
    mocks.billFindFirst.mockResolvedValueOnce({
      id: "bill-1",
      totalPaise: 500n,
      items: [{ id: "item-1", amountPaise: 100n, categoryId: null }],
      charges: [],
    });
    const response = await post("group-1", { billId: "bill-1", mode: "equal" });

    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("BILL_TOTAL_MISMATCH");
  });

  it("rejects incomplete split weights before persisting", async () => {
    const response = await post("group-1", {
      billId: "bill-1",
      mode: "by_shares",
      shares: { alice: 1 },
    });
    const result = await response.json();

    expect(response.status).toBe(422);
    expect(result.error.code).toBe("INVALID_SPLIT");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("reports unsupported stored category-rule modes", async () => {
    mocks.groupFindFirst.mockResolvedValueOnce({
      id: "group-1",
      members: [{ id: "member-1", userId: "alice" }],
      rules: [
        {
          categoryId: "category-1",
          member: { userId: "alice" },
          mode: "unsupported",
          ratio: 1,
        },
      ],
    });

    const response = await post("group-1", {
      billId: "bill-1",
      mode: "equal",
    });
    const result = await response.json();

    expect(response.status).toBe(500);
    expect(result.error.code).toBe("INVALID_GROUP_RULE");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("will not move a bill split to a different group", async () => {
    mocks.billSplitFindUnique.mockResolvedValueOnce({
      id: "split-1",
      groupId: "another-group",
    });
    const response = await post("group-1", {
      billId: "bill-1",
      mode: "equal",
    });

    expect(response.status).toBe(409);
    expect(mocks.shareDeleteMany).not.toHaveBeenCalled();
  });
});
