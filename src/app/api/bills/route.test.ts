import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  billFindUnique: vi.fn(),
  billFindMany: vi.fn(),
  billCreate: vi.fn(),
  categoryFindMany: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    rateLimit: { upsert: vi.fn(async () => ({ count: 1 })) },
    bill: {
      findUnique: mocks.billFindUnique,
      findMany: mocks.billFindMany,
      create: mocks.billCreate,
    },
    category: { findMany: mocks.categoryFindMany },
  },
}));

import { GET as GETBill } from "./[id]/route";
import { POST } from "./route";

const validBill = {
  clientId: "8a229a68-6761-4e52-a3de-97f89731d7c9",
  merchant: "Fresh Mart",
  billDate: "2026-11-29",
  source: "photo",
  totalPaise: "12900",
  ocrConfidence: 85,
  items: [
    {
      name: "Apples",
      qty: 2,
      unitPricePaise: "5000",
      amountPaise: "10000",
      categoryId: "category-groceries",
    },
    {
      name: "Milk",
      qty: 1,
      unitPricePaise: "2500",
      amountPaise: "2500",
      categoryId: null,
    },
  ],
  charges: [
    { kind: "cgst", amountPaise: "500" },
    { kind: "discount", amountPaise: "-100" },
  ],
};

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/bills", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function get(id: string) {
  return GETBill(new Request(`http://localhost/api/bills/${id}`), {
    params: Promise.resolve({ id }),
  });
}

describe("POST /api/bills", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
    mocks.billFindUnique.mockResolvedValue(null);
    mocks.billFindMany.mockResolvedValue([]);
    mocks.billCreate.mockResolvedValue({ id: "bill-1" });
    mocks.categoryFindMany.mockResolvedValue([{ id: "category-groceries" }]);
  });

  it("requires an authenticated user", async () => {
    mocks.getSession.mockResolvedValue(null);

    const response = await post(validBill);

    expect(response.status).toBe(401);
    expect(mocks.billFindUnique).not.toHaveBeenCalled();
  });

  it("rejects photo data so image bytes cannot be uploaded to the API", async () => {
    const response = await post({ ...validBill, photo: "encoded-photo" });

    expect(response.status).toBe(422);
    expect(mocks.billCreate).not.toHaveBeenCalled();
  });

  it("warns about a matching bill before creating a duplicate", async () => {
    mocks.billFindMany.mockResolvedValue([
      {
        id: "existing-bill",
        merchant: "  Fresh   Mart ",
        billDate: new Date("2026-11-29T00:00:00.000Z"),
        totalPaise: 12900n,
      },
    ]);

    const response = await post(validBill);
    const result = await response.json();

    expect(response.status).toBe(409);
    expect(result.error.code).toBe("DUPLICATE_BILL");
    expect(mocks.billFindMany.mock.calls[0]?.[0].where.userId).toBe("user-1");
    expect(mocks.billCreate).not.toHaveBeenCalled();
  });

  it("saves the bill and nested items/charges after duplicate confirmation", async () => {
    mocks.billFindMany.mockResolvedValue([
      {
        id: "existing-bill",
        merchant: "Fresh Mart",
        billDate: new Date("2026-11-29T00:00:00.000Z"),
        totalPaise: 12900n,
      },
    ]);

    const response = await post({ ...validBill, confirmDuplicate: true });

    expect(response.status).toBe(201);
    expect(mocks.billCreate).toHaveBeenCalledOnce();
    expect(mocks.billCreate.mock.calls[0]?.[0].data).toMatchObject({
      userId: "user-1",
      totalPaise: 12900n,
      items: { create: expect.any(Array) },
      charges: { create: expect.any(Array) },
      shares: { create: { userId: "user-1", sharePaise: 12900n } },
    });
  });

  it("returns 201 with the saved bill ID", async () => {
    const response = await post(validBill);
    const result = await response.json();

    expect(response.status).toBe(201);
    expect(result.data.id).toBe("bill-1");
    expect(mocks.billCreate).toHaveBeenCalledOnce();
  });

  it("returns field errors for invalid bill data", async () => {
    const response = await post({ ...validBill, totalPaise: "not-paise" });
    const result = await response.json();

    expect(response.status).toBe(422);
    expect(result.error.code).toBe("VALIDATION_ERROR");
    expect(result.error.fields.totalPaise).toEqual(
      expect.arrayContaining([expect.any(String)]),
    );
    expect(mocks.billCreate).not.toHaveBeenCalled();
  });

  it("returns 409 for a repeated client ID without creating another bill", async () => {
    mocks.billFindUnique.mockResolvedValue({ id: "already-saved" });

    const response = await post(validBill);
    const result = await response.json();

    expect(response.status).toBe(409);
    expect(result.error.code).toBe("CLIENT_ID_CONFLICT");
    expect(result.data.id).toBe("already-saved");
    expect(mocks.categoryFindMany).not.toHaveBeenCalled();
    expect(mocks.billCreate).not.toHaveBeenCalled();
  });
});

describe("GET /api/bills/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
  });

  it("forbids access to another user's bill", async () => {
    mocks.billFindUnique.mockResolvedValue({
      id: "bill-2",
      userId: "user-2",
    });

    const response = await get("bill-2");
    const result = await response.json();

    expect(response.status).toBe(403);
    expect(result.error.code).toBe("FORBIDDEN");
    expect(result.data).toBeUndefined();
  });

  it("answers a missing bill exactly like another user's bill", async () => {
    mocks.billFindUnique.mockResolvedValue({ id: "bill-2", userId: "user-2" });
    const otherUsers = await get("bill-2");
    mocks.billFindUnique.mockResolvedValue(null);
    const missing = await get("bill-3");

    expect(missing.status).toBe(otherUsers.status);
    expect(await missing.json()).toEqual(await otherUsers.json());
  });
});
