import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { testDatabaseUrl } from "@/test/database";

const getSession = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession } } }));

import { prisma } from "@/lib/prisma";
import { POST } from "./sync/route";

async function sync(operations: unknown) {
  const response = await POST(
    new Request("http://localhost/api/sync", {
      method: "POST",
      body: JSON.stringify(operations),
    }),
  );
  return { status: response.status, body: await response.json() };
}

function billOperation(merchant = "Fresh Mart", totalPaise = "10000") {
  const clientId = randomUUID();
  return {
    clientId,
    op: "bill.create",
    payload: {
      clientId,
      merchant,
      billDate: "2026-11-29",
      source: "photo",
      totalPaise,
      ocrConfidence: 85,
      items: [
        {
          name: "Apples",
          qty: 1,
          unitPricePaise: totalPaise,
          amountPaise: totalPaise,
          categoryId: null as string | null,
        },
      ],
      charges: [],
    },
  };
}

describe.skipIf(!testDatabaseUrl)("POST /api/sync (real Postgres)", () => {
  let userId = "";
  let goalId = "";

  async function createUser() {
    const user = await prisma.user.create({
      data: {
        name: "Sync test",
        email: `${randomUUID()}@example.com`,
        profile: { create: { monthlyIncomePaise: 500_000n } },
      },
    });
    return user.id;
  }

  function contributionOperation(overrides: Record<string, unknown> = {}) {
    const clientId = randomUUID();
    return {
      clientId,
      op: "contribution.create",
      payload: {
        clientId,
        goalId,
        amountPaise: "300000",
        contributedAt: "2026-10-30T10:00:00.000Z",
        ...overrides,
      },
    };
  }

  function editOperation(
    billId: string,
    updatedAt: string,
    changes: Record<string, unknown>,
  ) {
    return {
      clientId: randomUUID(),
      op: "bill.update",
      payload: { billId, updatedAt, changes },
    };
  }

  beforeEach(async () => {
    userId = await createUser();
    getSession.mockResolvedValue({ user: { id: userId } });
    const goal = await prisma.goal.create({
      data: {
        clientId: randomUUID(),
        userId,
        name: "PS5",
        targetPaise: 10_000_000n,
      },
    });
    goalId = goal.id;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { name: "Sync test" } });
    await prisma.$disconnect();
  });

  it("creates each record once when the same batch is sent twice", async () => {
    const batch = [billOperation(), contributionOperation()];
    const first = await sync(batch);
    const second = await sync(batch);

    expect(first.status).toBe(200);
    expect(
      first.body.data.results.map(({ status }: { status: string }) => status),
    ).toEqual(["saved", "saved"]);
    expect(
      second.body.data.results.map(({ status }: { status: string }) => status),
    ).toEqual(["duplicate", "duplicate"]);
    expect(second.body.data.results[0].id).toBe(first.body.data.results[0].id);

    const bills = await prisma.bill.findMany({
      where: { userId },
      include: { shares: true, items: true },
    });
    expect(bills).toHaveLength(1);
    expect(bills[0]!.items).toHaveLength(1);
    expect(bills[0]!.shares).toMatchObject([{ userId, sharePaise: 10_000n }]);
    const goal = await prisma.goal.findUniqueOrThrow({
      where: { id: goalId },
      include: { contributions: true },
    });
    expect(goal.contributions).toHaveLength(1);
    expect(goal.alreadySavedPaise).toBe(300_000n);
    // It counts in the cycle it was recorded in, not the one it synced in.
    expect(goal.contributions[0]!.contributedAt.toISOString()).toBe(
      "2026-10-30T10:00:00.000Z",
    );
  });

  it("creates each record once when the same batch is sent concurrently", async () => {
    const batch = [billOperation(), contributionOperation()];
    const responses = await Promise.all([1, 2, 3, 4].map(() => sync(batch)));
    for (const { body } of responses) {
      for (const result of body.data.results) {
        expect(["saved", "duplicate"]).toContain(result.status);
      }
    }
    expect(await prisma.bill.count({ where: { userId } })).toBe(1);
    expect(
      (await prisma.goal.findUniqueOrThrow({ where: { id: goalId } }))
        .alreadySavedPaise,
    ).toBe(300_000n);
  });

  it("acknowledges a bill that was edited after a lost response", async () => {
    const operation = billOperation();
    const { body } = await sync([operation]);
    const { id } = body.data.results[0];
    await prisma.bill.update({ where: { id }, data: { merchant: "Renamed" } });

    const retry = await sync([operation]);
    expect(retry.body.data.results[0]).toMatchObject({
      status: "duplicate",
      id,
    });
    expect(
      (await prisma.bill.findUniqueOrThrow({ where: { id } })).merchant,
    ).toBe("Renamed");
  });

  it("keeps the newer of two edits, in either order", async () => {
    const { body } = await sync([billOperation()]);
    const { id } = body.data.results[0];
    await prisma.bill.update({
      where: { id },
      data: { updatedAt: new Date("2026-11-01T00:00:00.000Z") },
    });
    const changes = (merchant: string, totalPaise: string) => ({
      merchant,
      ...(({ items, charges }) => ({ items, charges }))(
        billOperation(merchant, totalPaise).payload,
      ),
      totalPaise,
    });
    const newer = editOperation(
      id,
      "2026-11-03T00:00:00.000Z",
      changes("Newer", "20000"),
    );
    const older = editOperation(
      id,
      "2026-11-02T00:00:00.000Z",
      changes("Older", "30000"),
    );
    const result = await sync([newer, older, newer]);
    expect(
      result.body.data.results.map(({ status }: { status: string }) => status),
    ).toEqual(["saved", "stale", "stale"]);
    const bill = await prisma.bill.findUniqueOrThrow({
      where: { id },
      include: { shares: true, items: true },
    });
    expect(bill).toMatchObject({ merchant: "Newer", totalPaise: 20_000n });
    expect(bill.items).toHaveLength(1);
    // The share is derived from the total on the server.
    expect(bill.shares[0]!.sharePaise).toBe(20_000n);
  });

  it("does not let a fast device clock block later edits", async () => {
    const { body } = await sync([billOperation()]);
    const { id } = body.data.results[0];
    await sync([
      editOperation(id, "2999-01-01T00:00:00.000Z", { merchant: "Future" }),
    ]);
    const bill = await prisma.bill.findUniqueOrThrow({ where: { id } });
    expect(bill.merchant).toBe("Future");
    expect(bill.updatedAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("isolates a bad operation, and refuses other people's records", async () => {
    const otherId = await createUser();
    const otherGoal = await prisma.goal.create({
      data: {
        clientId: randomUUID(),
        userId: otherId,
        name: "Theirs",
        targetPaise: 10_000_000n,
      },
    });
    const otherBill = await prisma.bill.create({
      data: {
        clientId: randomUUID(),
        userId: otherId,
        merchant: "Theirs",
        billDate: new Date(),
        source: "photo",
        totalPaise: 1n,
      },
    });
    const unbalanced = billOperation();
    unbalanced.payload.totalPaise = "99999";
    const unknownCategory = billOperation();
    unknownCategory.payload.items[0]!.categoryId = "missing";
    const mismatched = { ...billOperation(), clientId: randomUUID() };

    const { status, body } = await sync([
      unbalanced,
      unknownCategory,
      mismatched,
      contributionOperation({ goalId: otherGoal.id }),
      contributionOperation({ amountPaise: "0" }),
      editOperation(otherBill.id, new Date().toISOString(), { merchant: "X" }),
      editOperation("", "not-a-date", {}),
      billOperation("Good"),
    ]);
    expect(status).toBe(200);
    expect(
      body.data.results.map((result: { status: string }) => result.status),
    ).toEqual([...Array(7).fill("rejected"), "saved"]);
    expect(await prisma.bill.count({ where: { userId } })).toBe(1);
    expect(
      (await prisma.bill.findUniqueOrThrow({ where: { id: otherBill.id } }))
        .merchant,
    ).toBe("Theirs");
  });

  it("refuses to edit a split bill", async () => {
    const { body } = await sync([billOperation()]);
    const { id } = body.data.results[0];
    const group = await prisma.group.create({
      data: {
        clientId: randomUUID(),
        createdById: userId,
        name: "Flat",
        type: "flat",
      },
    });
    await prisma.billSplit.create({
      data: { groupId: group.id, billId: id, payerId: userId, mode: "equal" },
    });
    const edit = await sync([
      editOperation(id, new Date().toISOString(), { merchant: "X" }),
    ]);
    expect(edit.body.data.results[0].status).toBe("rejected");
  });
});

describe("POST /api/sync (request checks)", () => {
  it("requires a session", async () => {
    getSession.mockResolvedValue(null);
    expect((await sync([])).status).toBe(401);
  });

  it("rejects malformed batches", async () => {
    getSession.mockResolvedValue({ user: { id: "user-1" } });
    expect((await sync({ bills: [] })).status).toBe(422);
    expect((await sync([{ clientId: "x", op: "drop" }])).status).toBe(422);
    const broken = await POST(
      new Request("http://localhost/api/sync", { method: "POST", body: "{" }),
    );
    expect(broken.status).toBe(400);
  });
});
