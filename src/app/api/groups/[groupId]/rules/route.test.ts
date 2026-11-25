import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  memberFindUnique: vi.fn(),
  memberFindMany: vi.fn(),
  categoryFindMany: vi.fn(),
  ruleDeleteMany: vi.fn(),
  ruleCreateMany: vi.fn(),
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
    groupMember: {
      findUnique: mocks.memberFindUnique,
      findMany: mocks.memberFindMany,
    },
    category: { findMany: mocks.categoryFindMany },
    $transaction: mocks.transaction,
  },
}));

import { PUT } from "./route";

function put(body: unknown) {
  return PUT(
    new Request("http://localhost/api/groups/group-1/rules", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ groupId: "group-1" }) },
  );
}

describe("PUT /api/groups/[groupId]/rules", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "alice" } });
    mocks.memberFindUnique.mockResolvedValue({ groupId: "group-1" });
    mocks.memberFindMany.mockResolvedValue([{ id: "member-alice" }]);
    mocks.categoryFindMany.mockResolvedValue([{ id: "category-rent" }]);
    mocks.ruleDeleteMany.mockResolvedValue({ count: 0 });
    mocks.ruleCreateMany.mockResolvedValue({ count: 1 });
    mocks.transaction.mockImplementation(async (operation) =>
      operation({
        splitRule: {
          deleteMany: mocks.ruleDeleteMany,
          createMany: mocks.ruleCreateMany,
        },
      }),
    );
  });

  it("replaces rules only for group members and validates their references", async () => {
    const response = await put({
      rules: [
        {
          categoryId: "category-rent",
          memberId: "member-alice",
          mode: "ratio",
          ratio: 40,
        },
      ],
    });
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.data.saved).toBe(1);
    expect(mocks.ruleDeleteMany).toHaveBeenCalledWith({
      where: { groupId: "group-1" },
    });
    expect(mocks.ruleCreateMany).toHaveBeenCalledWith({
      data: [
        {
          groupId: "group-1",
          categoryId: "category-rent",
          memberId: "member-alice",
          mode: "ratio",
          ratio: 40,
        },
      ],
    });
  });

  it("rejects non-member references and duplicate rules", async () => {
    mocks.memberFindMany.mockResolvedValueOnce([]);
    const invalidReference = await put({
      rules: [
        {
          categoryId: "category-rent",
          memberId: "not-in-group",
          mode: "exclude",
          ratio: 0,
        },
      ],
    });
    expect(invalidReference.status).toBe(422);

    const duplicate = await put({
      rules: [
        {
          categoryId: "category-rent",
          memberId: "member-alice",
          mode: "exclude",
          ratio: 0,
        },
        {
          categoryId: "category-rent",
          memberId: "member-alice",
          mode: "exclude",
          ratio: 0,
        },
      ],
    });
    expect(duplicate.status).toBe(422);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
