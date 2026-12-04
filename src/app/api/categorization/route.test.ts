import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  categoryFindFirst: vi.fn(),
  itemRuleUpsert: vi.fn(),
  merchantPreferenceUpsert: vi.fn(),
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
    category: { findFirst: mocks.categoryFindFirst },
    personalItemCategoryRule: { upsert: mocks.itemRuleUpsert },
    merchantCategoryPreference: { upsert: mocks.merchantPreferenceUpsert },
    $transaction: mocks.transaction,
  },
}));

import { POST } from "./route";

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/categorization", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

describe("POST /api/categorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
    mocks.categoryFindFirst.mockResolvedValue({ id: "category-groceries" });
    mocks.itemRuleUpsert.mockResolvedValue({});
    mocks.merchantPreferenceUpsert.mockResolvedValue({});
    mocks.transaction.mockImplementation(async (operation) =>
      operation({
        personalItemCategoryRule: { upsert: mocks.itemRuleUpsert },
        merchantCategoryPreference: {
          upsert: mocks.merchantPreferenceUpsert,
        },
      }),
    );
  });

  it("requires authentication and validates the selected category", async () => {
    mocks.getSession.mockResolvedValueOnce(null);

    const unauthorized = await post({
      itemName: "Doodh",
      categoryId: "category-groceries",
    });

    expect(unauthorized.status).toBe(401);
    expect(mocks.transaction).not.toHaveBeenCalled();

    mocks.categoryFindFirst.mockResolvedValueOnce(null);
    const invalidCategory = await post({
      itemName: "Doodh",
      categoryId: "missing-category",
    });

    expect(invalidCategory.status).toBe(422);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("persists the normalized manual rule for the authenticated user", async () => {
    const response = await post({
      merchant: "  Fresh   Mart ",
      itemName: "  Doodh  ",
      categoryId: "category-groceries",
    });
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.data.saved).toBe(true);
    // Built-in categories, or the user's own: never another user's.
    expect(mocks.categoryFindFirst).toHaveBeenCalledWith({
      where: {
        id: "category-groceries",
        OR: [{ userId: null }, { userId: "user-1" }],
      },
      select: { id: true },
    });
    expect(mocks.transaction).toHaveBeenCalledOnce();
    expect(mocks.itemRuleUpsert).toHaveBeenCalledWith({
      where: {
        userId_itemKey: { userId: "user-1", itemKey: "doodh" },
      },
      update: { categoryId: "category-groceries" },
      create: {
        userId: "user-1",
        itemKey: "doodh",
        categoryId: "category-groceries",
      },
    });
    expect(mocks.merchantPreferenceUpsert).toHaveBeenCalledWith({
      where: {
        userId_merchantKey: { userId: "user-1", merchantKey: "fresh mart" },
      },
      update: { categoryId: "category-groceries" },
      create: {
        userId: "user-1",
        merchantKey: "fresh mart",
        categoryId: "category-groceries",
      },
    });
  });

  it("allows saving an uncategorized item rule", async () => {
    const response = await post({
      itemName: "Unrecognized item",
      categoryId: null,
    });

    expect(response.status).toBe(200);
    expect(mocks.categoryFindFirst).not.toHaveBeenCalled();
    expect(mocks.transaction).toHaveBeenCalledOnce();
    expect(mocks.itemRuleUpsert).toHaveBeenCalledWith({
      where: {
        userId_itemKey: { userId: "user-1", itemKey: "unrecognized item" },
      },
      update: { categoryId: null },
      create: {
        userId: "user-1",
        itemKey: "unrecognized item",
        categoryId: null,
      },
    });
    expect(mocks.merchantPreferenceUpsert).not.toHaveBeenCalled();
  });

  it("rejects malformed personal rules", async () => {
    const response = await post({ itemName: "", categoryId: null });
    const result = await response.json();

    expect(response.status).toBe(422);
    expect(result.error.code).toBe("VALIDATION_ERROR");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
