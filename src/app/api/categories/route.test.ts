import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  findMany: vi.fn(),
  findFirst: vi.fn(),
  create: vi.fn(),
  remove: vi.fn(),
  deleteRules: vi.fn(),
  deletePreferences: vi.fn(),
  deleteItemRules: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));

vi.mock("@/lib/prisma", () => {
  const client = {
    category: {
      findMany: mocks.findMany,
      findFirst: mocks.findFirst,
      create: mocks.create,
      delete: mocks.remove,
    },
    splitRule: { deleteMany: mocks.deleteRules },
    merchantCategoryPreference: { deleteMany: mocks.deletePreferences },
    personalItemCategoryRule: { deleteMany: mocks.deleteItemRules },
  };
  return {
    prisma: {
      ...client,
      $transaction: async (run: (transaction: typeof client) => unknown) =>
        run(client),
    },
  };
});

import { DELETE } from "./[categoryId]/route";
import { POST } from "./route";

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/categories", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );
}

function remove(categoryId: string) {
  return DELETE(new Request("http://localhost/api/categories/x"), {
    params: Promise.resolve({ categoryId }),
  });
}

const builtIn = {
  id: "category-groceries",
  name: "Groceries",
  keywords: ["atta"],
  userId: null,
};

describe("POST /api/categories", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
    mocks.findMany.mockResolvedValue([builtIn]);
    mocks.create.mockImplementation(async ({ data }) => ({
      id: "category-new",
      name: data.name,
      keywords: data.keywords,
    }));
  });

  it("requires a session", async () => {
    mocks.getSession.mockResolvedValueOnce(null);
    expect((await post({ name: "Pets" })).status).toBe(401);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("rejects a blank, too long or symbol-only name", async () => {
    for (const name of ["   ", "x".repeat(41), "!!!"]) {
      expect((await post({ name })).status, name).toBe(422);
    }
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("makes a category of the user's own, matching items named like it", async () => {
    const response = await post({ name: "  Pet   care " });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      data: {
        id: "category-new",
        name: "Pet care",
        keywords: ["pet care"],
        custom: true,
      },
    });
    expect(mocks.findMany).toHaveBeenCalledWith({
      where: { OR: [{ userId: null }, { userId: "user-1" }] },
      select: { id: true, name: true, keywords: true, userId: true },
    });
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: "user-1", name: "Pet care" }),
      }),
    );
  });

  it("returns the existing category for a name already taken, in any case", async () => {
    const response = await post({ name: "groceries" });

    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatchObject({
      code: "CATEGORY_EXISTS",
      existing: { id: "category-groceries", custom: false },
    });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("caps how many a user can make", async () => {
    mocks.findMany.mockResolvedValueOnce(
      Array.from({ length: 50 }, (_, index) => ({
        id: `own-${index}`,
        name: `Own ${index}`,
        keywords: [],
        userId: "user-1",
      })),
    );
    const response = await post({ name: "One more" });

    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("TOO_MANY_CATEGORIES");
  });
});

describe("DELETE /api/categories/[categoryId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
  });

  it("requires a session", async () => {
    mocks.getSession.mockResolvedValueOnce(null);
    expect((await remove("category-own")).status).toBe(401);
  });

  it("answers 404 for a built-in or another user's category", async () => {
    mocks.findFirst.mockResolvedValueOnce(null);
    const response = await remove("category-groceries");

    expect(response.status).toBe(404);
    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { id: "category-groceries", userId: "user-1" },
      select: { id: true },
    });
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("deletes the user's own, with the rules that pointed at it", async () => {
    mocks.findFirst.mockResolvedValueOnce({ id: "category-own" });
    const response = await remove("category-own");

    expect(response.status).toBe(200);
    const byCategory = { where: { categoryId: "category-own" } };
    expect(mocks.deleteRules).toHaveBeenCalledWith(byCategory);
    expect(mocks.deletePreferences).toHaveBeenCalledWith(byCategory);
    expect(mocks.deleteItemRules).toHaveBeenCalledWith(byCategory);
    expect(mocks.remove).toHaveBeenCalledWith({
      where: { id: "category-own" },
    });
  });
});
