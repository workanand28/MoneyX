import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  settlementUpdateMany: vi.fn(),
  settlementFindFirst: vi.fn(),
  settlementCount: vi.fn(),
  splitFindUnique: vi.fn(),
  splitDelete: vi.fn(),
  shareDeleteMany: vi.fn(),
  shareCreate: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/prisma", () => {
  const transaction = {
    billSplit: { findUnique: mocks.splitFindUnique, delete: mocks.splitDelete },
    share: { deleteMany: mocks.shareDeleteMany, create: mocks.shareCreate },
    settlement: {
      updateMany: mocks.settlementUpdateMany,
      findFirst: mocks.settlementFindFirst,
      count: mocks.settlementCount,
    },
  };
  return {
    prisma: {
      ...transaction,
      $transaction: (run: (client: unknown) => unknown) => run(transaction),
    },
  };
});

import { DELETE as cancelSettlement } from "./settlements/[settlementId]/route";
import { DELETE as removeSplit } from "./split/route";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getSession.mockResolvedValue({ user: { id: "bob" } });
});

describe("DELETE settlement", () => {
  const cancel = () =>
    cancelSettlement(new Request("http://localhost", { method: "DELETE" }), {
      params: Promise.resolve({ groupId: "group-1", settlementId: "pay-1" }),
    });

  it("cancels only a pending payment the caller may still cancel", async () => {
    mocks.settlementUpdateMany.mockResolvedValue({ count: 1 });
    expect((await cancel()).status).toBe(200);
    expect(mocks.settlementUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "pay-1",
        groupId: "group-1",
        status: "pending",
        OR: [
          { toUserId: "bob" },
          { userId: "bob", recipientConfirmedAt: null },
        ],
      },
      data: { status: "cancelled" },
    });
  });

  it("distinguishes outsiders from payments that can no longer be cancelled", async () => {
    mocks.settlementUpdateMany.mockResolvedValue({ count: 0 });
    mocks.settlementFindFirst.mockResolvedValue(null);
    expect((await cancel()).status).toBe(403);

    for (const status of ["pending", "settled"]) {
      mocks.settlementFindFirst.mockResolvedValue({ status });
      expect((await cancel()).status).toBe(409);
    }

    mocks.getSession.mockResolvedValue(null);
    expect((await cancel()).status).toBe(401);
  });
});

describe("DELETE split", () => {
  const remove = () =>
    removeSplit(
      new Request("http://localhost/api?billId=bill-1", { method: "DELETE" }),
      { params: Promise.resolve({ groupId: "group-1" }) },
    );
  const split = {
    id: "split-1",
    groupId: "group-1",
    payerId: "bob",
    bill: { totalPaise: 900n },
  };

  it("returns the whole bill to its payer", async () => {
    mocks.splitFindUnique.mockResolvedValue(split);
    mocks.settlementCount.mockResolvedValue(0);
    expect((await remove()).status).toBe(200);
    expect(mocks.shareCreate).toHaveBeenCalledWith({
      data: { billId: "bill-1", userId: "bob", sharePaise: 900n },
    });
  });

  it("is limited to the payer, this group, and no pending payments", async () => {
    mocks.settlementCount.mockResolvedValue(0);
    for (const other of [
      null,
      { ...split, payerId: "alice" },
      { ...split, groupId: "group-2" },
    ]) {
      mocks.splitFindUnique.mockResolvedValue(other);
      expect((await remove()).status).toBe(403);
    }
    mocks.splitFindUnique.mockResolvedValue(split);
    mocks.settlementCount.mockResolvedValue(1);
    expect((await remove()).status).toBe(409);
    mocks.getSession.mockResolvedValue(null);
    expect((await remove()).status).toBe(401);
    expect(mocks.splitDelete).not.toHaveBeenCalled();
  });
});
