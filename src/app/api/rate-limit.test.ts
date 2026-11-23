import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { testDatabaseUrl } from "@/test/database";

const getSession = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession } } }));

import { prisma } from "@/lib/prisma";
import {
  BILL_CREATION_LIMIT,
  consumeRateLimit,
  deleteOldRateLimits,
} from "@/lib/rate-limit";
import { POST as createBill } from "./bills/route";
import { POST as sync } from "./sync/route";

function bill() {
  return {
    clientId: randomUUID(),
    merchant: "Limit Mart",
    billDate: "2026-11-29",
    source: "manual",
    totalPaise: "100",
    ocrConfidence: null,
    items: [
      {
        name: "Thing",
        qty: 1,
        unitPricePaise: "100",
        amountPaise: "100",
        categoryId: null,
      },
    ],
    charges: [],
    confirmDuplicate: true,
  };
}

const request = (body: unknown) =>
  new Request("http://localhost/api", {
    method: "POST",
    body: JSON.stringify(body),
  });

describe.skipIf(!testDatabaseUrl)("rate limits (real Postgres)", () => {
  let userId = "";

  beforeEach(async () => {
    const user = await prisma.user.create({
      data: { name: "Rate test", email: `${randomUUID()}@example.com` },
    });
    userId = user.id;
    getSession.mockResolvedValue({ user: { id: userId } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { name: "Rate test" } });
    await prisma.$disconnect();
  });

  /** Leaves room for exactly one more bill in this window. */
  async function fillAllButOne() {
    await consumeRateLimit(`bills:${userId}`, {
      ...BILL_CREATION_LIMIT,
      cost: BILL_CREATION_LIMIT.limit - 1,
    });
  }

  it("counts per key and starts again in the next window", async () => {
    const key = randomUUID();
    const at = (seconds: number) => new Date(seconds * 1000);
    const use = (name: string, seconds: number) =>
      consumeRateLimit(name, {
        limit: 2,
        windowSeconds: 60,
        now: at(seconds),
      });
    expect(await use(key, 600)).toEqual({ allowed: true });
    expect(await use(key, 610)).toEqual({ allowed: true });
    expect(await use(key, 620)).toEqual({
      allowed: false,
      retryAfterSeconds: 40,
    });
    expect(await use(`${key}-other`, 620)).toEqual({ allowed: true });
    expect(await use(key, 660)).toEqual({ allowed: true });
  });

  it("does not let parallel requests slip past the limit", async () => {
    const key = randomUUID();
    const now = new Date();
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        consumeRateLimit(key, { limit: 5, windowSeconds: 3600, now }),
      ),
    );
    expect(results.filter(({ allowed }) => allowed)).toHaveLength(5);
  });

  it("stops creating bills at the limit", async () => {
    await fillAllButOne();
    expect((await createBill(request(bill()))).status).toBe(201);
    const refused = await createBill(request(bill()));
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await refused.json()).error.code).toBe("RATE_LIMITED");
    expect(await prisma.bill.count({ where: { userId } })).toBe(1);
  });

  it("stops a sync batch that would pass the limit, without saving part of it", async () => {
    await fillAllButOne();
    const batch = [bill(), bill()].map((payload) => ({
      clientId: payload.clientId,
      op: "bill.create",
      payload,
    }));
    expect((await sync(request(batch))).status).toBe(429);
    expect(await prisma.bill.count({ where: { userId } })).toBe(0);
  });

  it("still saves bills when the limit cannot be counted", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const upsert = vi
      .spyOn(prisma.rateLimit, "upsert")
      .mockRejectedValue(new Error("no such table"));
    const response = await createBill(request(bill()));
    upsert.mockRestore();
    expect(response.status).toBe(201);
  });

  it("deletes windows that no longer matter", async () => {
    const key = randomUUID();
    const now = new Date();
    await consumeRateLimit(key, {
      limit: 1,
      windowSeconds: 60,
      now: new Date(0),
    });
    await consumeRateLimit(key, { limit: 1, windowSeconds: 60, now });
    await deleteOldRateLimits(now);
    expect(await prisma.rateLimit.count({ where: { key } })).toBe(1);
  });
});
