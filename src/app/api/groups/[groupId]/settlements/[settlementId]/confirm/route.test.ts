import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  findFirst: vi.fn(),
  updateMany: vi.fn(),
  findUniqueOrThrow: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));
vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { $transaction: mocks.transaction },
}));

import { POST } from "./route";

function confirm() {
  return POST(
    new Request(
      "http://localhost/api/groups/group-1/settlements/settlement-1/confirm",
      { method: "POST" },
    ),
    {
      params: Promise.resolve({
        groupId: "group-1",
        settlementId: "settlement-1",
      }),
    },
  );
}

describe("POST settlement confirmation", () => {
  let state: {
    status: string;
    senderConfirmedAt: Date | null;
    recipientConfirmedAt: Date | null;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    state = {
      status: "pending",
      senderConfirmedAt: null,
      recipientConfirmedAt: null,
    };
    mocks.getSession.mockResolvedValue({ user: { id: "bob" } });
    mocks.findFirst.mockImplementation(async () => ({
      id: "settlement-1",
      userId: "bob",
      toUserId: "alice",
      ...state,
    }));
    mocks.updateMany.mockImplementation(async ({ where, data }) => {
      if (data.senderConfirmedAt)
        state.senderConfirmedAt = data.senderConfirmedAt;
      if (data.recipientConfirmedAt)
        state.recipientConfirmedAt = data.recipientConfirmedAt;
      if (
        where.status === "pending" &&
        state.senderConfirmedAt &&
        state.recipientConfirmedAt
      ) {
        state.status = "settled";
      }
      return { count: 1 };
    });
    mocks.findUniqueOrThrow.mockImplementation(async () => ({ ...state }));
    mocks.transaction.mockImplementation((operation) =>
      operation({
        settlement: {
          findFirst: mocks.findFirst,
          updateMany: mocks.updateMany,
          findUniqueOrThrow: mocks.findUniqueOrThrow,
        },
      }),
    );
  });

  it("requires both sender and recipient to confirm before marking paid", async () => {
    const senderResponse = await confirm();
    const senderResult = await senderResponse.json();
    expect(senderResponse.status).toBe(200);
    expect(senderResult.data).toMatchObject({
      status: "pending",
      senderConfirmed: true,
      recipientConfirmed: false,
    });

    mocks.getSession.mockResolvedValue({ user: { id: "alice" } });
    const recipientResponse = await confirm();
    const recipientResult = await recipientResponse.json();
    expect(recipientResponse.status).toBe(200);
    expect(recipientResult.data).toMatchObject({
      status: "settled",
      senderConfirmed: true,
      recipientConfirmed: true,
    });
  });

  it("does not allow another group member to confirm the payment", async () => {
    mocks.getSession.mockResolvedValue({ user: { id: "mallory" } });
    const response = await confirm();

    expect(response.status).toBe(403);
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });
});
