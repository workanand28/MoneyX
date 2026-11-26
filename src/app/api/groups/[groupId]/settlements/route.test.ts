import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  groupFindFirst: vi.fn(),
  settlementFindUnique: vi.fn(),
  settlementFindFirst: vi.fn(),
  settlementCreate: vi.fn(),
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
    $transaction: mocks.transaction,
  },
}));

import { POST } from "./route";

function request(body: unknown) {
  return POST(
    new Request("http://localhost/api/groups/group-1/settlements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ groupId: "group-1" }) },
  );
}

describe("POST /api/groups/[groupId]/settlements", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "bob" } });
    mocks.groupFindFirst.mockResolvedValue({
      members: [
        {
          userId: "alice",
          user: { name: "Alice", profile: { upiVpa: "alice@upi" } },
        },
        { userId: "bob", user: { name: "Bob", profile: { upiVpa: null } } },
      ],
      billSplits: [
        {
          payerId: "alice",
          bill: { totalPaise: 1000n },
          shares: [
            { userId: "alice", sharePaise: 400n },
            { userId: "bob", sharePaise: 600n },
          ],
        },
      ],
      settlements: [],
    });
    mocks.settlementFindUnique.mockResolvedValue(null);
    mocks.settlementFindFirst.mockResolvedValue(null);
    mocks.settlementCreate.mockResolvedValue({ id: "settlement-1" });
    mocks.transaction.mockImplementation((operation) =>
      operation({
        group: { findFirst: mocks.groupFindFirst },
        settlement: {
          findUnique: mocks.settlementFindUnique,
          findFirst: mocks.settlementFindFirst,
          create: mocks.settlementCreate,
        },
      }),
    );
  });

  it("creates an exact UPI link for the outstanding debt", async () => {
    const response = await request({
      clientId: "11111111-1111-4111-8111-111111111111",
      toUserId: "alice",
      amountPaise: "600",
    });
    const result = await response.json();

    expect(response.status).toBe(201);
    expect(result.data.settlementId).toBe("settlement-1");
    const params = new URL(result.data.upiUrl).searchParams;
    expect(params.get("pa")).toBe("alice@upi");
    expect(params.get("pn")).toBe("Alice");
    expect(params.get("am")).toBe("6.00");
    expect(params.get("cu")).toBe("INR");
    expect(params.get("tn")).toBe("MoneyX");
    expect(mocks.settlementCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          groupId: "group-1",
          userId: "bob",
          toUserId: "alice",
          amountPaise: 600n,
          recipientVpa: "alice@upi",
        }),
      }),
    );
  });

  it("rejects amounts greater than the outstanding debt", async () => {
    const response = await request({
      clientId: "11111111-1111-4111-8111-111111111111",
      toUserId: "alice",
      amountPaise: "601",
    });
    const result = await response.json();

    expect(response.status).toBe(422);
    expect(result.error.code).toBe("AMOUNT_EXCEEDS_BALANCE");
    expect(mocks.settlementCreate).not.toHaveBeenCalled();
  });

  it("returns the original payment link for an idempotent retry", async () => {
    mocks.settlementFindUnique.mockResolvedValueOnce({
      id: "settlement-1",
      groupId: "group-1",
      toUserId: "alice",
      amountPaise: 600n,
      recipientVpa: "alice@upi",
      recipient: { name: "Alice" },
    });
    const response = await request({
      clientId: "11111111-1111-4111-8111-111111111111",
      toUserId: "alice",
      amountPaise: "600",
    });
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.data.settlementId).toBe("settlement-1");
    expect(new URL(result.data.upiUrl).searchParams.get("am")).toBe("6.00");
    expect(mocks.settlementCreate).not.toHaveBeenCalled();
  });

  it("requires a saved recipient UPI ID", async () => {
    mocks.groupFindFirst.mockResolvedValueOnce({
      members: [
        { userId: "alice", user: { name: "Alice", profile: { upiVpa: null } } },
        { userId: "bob", user: { name: "Bob", profile: { upiVpa: null } } },
      ],
      billSplits: [
        {
          payerId: "alice",
          bill: { totalPaise: 1000n },
          shares: [
            { userId: "alice", sharePaise: 400n },
            { userId: "bob", sharePaise: 600n },
          ],
        },
      ],
      settlements: [],
    });
    const response = await request({
      clientId: "11111111-1111-4111-8111-111111111111",
      toUserId: "alice",
      amountPaise: "600",
    });
    const result = await response.json();

    expect(response.status).toBe(422);
    expect(result.error.code).toBe("MISSING_VPA");
    expect(mocks.settlementCreate).not.toHaveBeenCalled();
  });
});
