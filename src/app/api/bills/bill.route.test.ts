import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  billFindUnique: vi.fn(),
  billUpdate: vi.fn(),
  billDelete: vi.fn(),
  shareUpsert: vi.fn(),
  categoryCount: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/prisma", () => {
  const transaction = {
    bill: {
      findUnique: mocks.billFindUnique,
      update: mocks.billUpdate,
      delete: mocks.billDelete,
    },
    share: { upsert: mocks.shareUpsert },
  };
  return {
    prisma: {
      ...transaction,
      category: { count: mocks.categoryCount },
      $transaction: (run: (client: unknown) => unknown) => run(transaction),
    },
  };
});

import { DELETE, PATCH } from "./[id]/route";

const context = { params: Promise.resolve({ id: "bill-1" }) };
const savedBill = {
  id: "bill-1",
  clientId: "client-1",
  merchant: "Cafe",
  billDate: new Date("2026-11-28T00:00:00.000Z"),
  source: "photo",
  totalPaise: 500n,
  ocrConfidence: 90,
  items: [],
  charges: [],
  split: null,
};
const amounts = {
  totalPaise: "500",
  items: [
    {
      name: "Tea",
      qty: 1,
      unitPricePaise: "500",
      amountPaise: "500",
      categoryId: null,
    },
  ],
  charges: [],
};

function patch(body: unknown) {
  return PATCH(
    new Request("http://localhost/api/bills/bill-1", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
    context,
  );
}

function remove() {
  return DELETE(
    new Request("http://localhost/api/bills/bill-1", { method: "DELETE" }),
    context,
  );
}

describe("PATCH and DELETE /api/bills/[id]", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
    mocks.billFindUnique.mockResolvedValue({ userId: "user-1", split: null });
    mocks.billUpdate.mockResolvedValue(savedBill);
  });

  it("requires a session", async () => {
    mocks.getSession.mockResolvedValue(null);
    expect((await patch({ merchant: "New" })).status).toBe(401);
    expect((await remove()).status).toBe(401);
  });

  it("forbids another user's or a missing bill", async () => {
    for (const bill of [null, { userId: "user-2", split: null }]) {
      mocks.billFindUnique.mockResolvedValue(bill);
      expect((await patch({ merchant: "New" })).status).toBe(403);
      expect((await remove()).status).toBe(403);
    }
    expect(mocks.billUpdate).not.toHaveBeenCalled();
    expect(mocks.billDelete).not.toHaveBeenCalled();
  });

  it("refuses to change or delete a bill that is split with a group", async () => {
    mocks.billFindUnique.mockResolvedValue({
      userId: "user-1",
      split: { id: "split-1" },
    });
    for (const response of [await patch(amounts), await remove()]) {
      expect(response.status).toBe(409);
      expect((await response.json()).error.code).toBe("BILL_IS_SPLIT");
    }
    expect(mocks.billDelete).not.toHaveBeenCalled();
  });

  it("keeps the owner's True Spend share equal to the new total", async () => {
    expect((await patch(amounts)).status).toBe(200);
    expect(mocks.shareUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { sharePaise: 500n } }),
    );
  });

  it("returns field errors for empty, partial or unbalanced changes", async () => {
    const fieldsFor = async (body: unknown) => {
      const response = await patch(body);
      expect(response.status).toBe(422);
      return (await response.json()).error.fields;
    };
    expect(await fieldsFor({})).toHaveProperty("_form");
    expect(await fieldsFor({ totalPaise: "500" })).toHaveProperty("totalPaise");
    expect(await fieldsFor({ ...amounts, totalPaise: "900" })).toHaveProperty(
      "totalPaise",
    );
    expect(
      await fieldsFor({
        ...amounts,
        items: [{ ...amounts.items[0], name: "" }],
      }),
    ).toHaveProperty(["items.0.name"]);
    expect(mocks.billUpdate).not.toHaveBeenCalled();
  });

  it("deletes the owner's unsplit bill", async () => {
    expect((await remove()).status).toBe(200);
    expect(mocks.billDelete).toHaveBeenCalledWith({ where: { id: "bill-1" } });
  });
});
