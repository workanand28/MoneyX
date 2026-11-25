import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  groupFindFirst: vi.fn(),
  memberDeleteMany: vi.fn(),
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
    groupMember: { deleteMany: mocks.memberDeleteMany },
  },
}));

import { DELETE } from "./route";

describe("DELETE /api/groups/[groupId]/members/me", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
    mocks.groupFindFirst.mockResolvedValue({
      members: [{ userId: "user-1" }],
      billSplits: [],
      settlements: [],
    });
    mocks.memberDeleteMany.mockResolvedValue({ count: 1 });
  });

  it("removes the current user's group membership", async () => {
    const response = await DELETE(
      new Request("http://localhost/api/groups/group-1/members/me", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ groupId: "group-1" }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.memberDeleteMany).toHaveBeenCalledWith({
      where: { groupId: "group-1", userId: "user-1" },
    });
  });

  it("reports when the user is not a member", async () => {
    mocks.groupFindFirst.mockResolvedValueOnce(null);
    const response = await DELETE(
      new Request("http://localhost/api/groups/group-1/members/me", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ groupId: "group-1" }) },
    );
    expect(response.status).toBe(404);
  });

  it("prevents leaving with an unsettled balance", async () => {
    mocks.groupFindFirst.mockResolvedValueOnce({
      members: [{ userId: "user-1" }, { userId: "payer" }],
      billSplits: [
        {
          payerId: "payer",
          bill: { totalPaise: 100n },
          shares: [{ userId: "user-1", sharePaise: 100n }],
        },
      ],
      settlements: [],
    });

    const response = await DELETE(
      new Request("http://localhost/api/groups/group-1/members/me", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ groupId: "group-1" }) },
    );

    expect(response.status).toBe(409);
    expect(mocks.memberDeleteMany).not.toHaveBeenCalled();
  });
});
