import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { testDatabaseUrl } from "@/test/database";

const getSession = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession } } }));

import { prisma } from "@/lib/prisma";
import { DELETE as removeSaving } from "./goals/[goalId]/contributions/[contributionId]/route";
import { POST as addSaving } from "./goals/[goalId]/contributions/route";
import { POST as sync } from "./sync/route";

describe.skipIf(!testDatabaseUrl)("goal savings (real Postgres)", () => {
  let userId = "";
  let goalId = "";

  const save = async (amountPaise: string) => {
    const response = await addSaving(
      new Request("http://localhost/api", {
        method: "POST",
        body: JSON.stringify({ clientId: randomUUID(), amountPaise }),
      }),
      { params: Promise.resolve({ goalId }) },
    );
    return { status: response.status, body: await response.json() };
  };
  const undo = async (contributionId: string) => {
    const response = await removeSaving(new Request("http://localhost/api"), {
      params: Promise.resolve({ goalId, contributionId }),
    });
    return { status: response.status, body: await response.json() };
  };
  const savedPaise = async () =>
    (await prisma.goal.findUniqueOrThrow({ where: { id: goalId } }))
      .alreadySavedPaise;

  beforeEach(async () => {
    const user = await prisma.user.create({
      data: { name: "Savings test", email: `${randomUUID()}@example.com` },
    });
    userId = user.id;
    getSession.mockResolvedValue({ user: { id: userId } });
    const goal = await prisma.goal.create({
      data: {
        clientId: randomUUID(),
        userId,
        name: "Trip",
        targetPaise: 100_000n,
        targetMonths: 4,
      },
    });
    goalId = goal.id;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { name: "Savings test" } });
    await prisma.$disconnect();
  });

  it("never saves past the target", async () => {
    expect((await save("60000")).status).toBe(201);

    const over = await save("50000");
    expect(over.status).toBe(422);
    expect(over.body.error).toMatchObject({
      code: "OVER_TARGET",
      message: "Only ₹400 is left to save for Trip.",
    });

    const last = await save("40000");
    expect(last.status).toBe(201);
    expect(last.body.data.alreadySavedPaise).toBe("100000");

    const funded = await save("100");
    expect(funded.body.error.message).toBe("Trip is already fully saved.");
    expect(await savedPaise()).toBe(100_000n);
    expect(await prisma.contribution.count({ where: { goalId } })).toBe(2);
  });

  it("lets only one of two savings at once fill the goal", async () => {
    const results = await Promise.all([save("60000"), save("60000")]);
    expect(results.map(({ status }) => status).sort()).toEqual([201, 422]);
    expect(await savedPaise()).toBe(60_000n);
  });

  it("refuses offline savings past the target when they sync", async () => {
    const clientId = randomUUID();
    const response = await sync(
      new Request("http://localhost/api/sync", {
        method: "POST",
        body: JSON.stringify([
          {
            clientId,
            op: "contribution.create",
            payload: {
              clientId,
              goalId,
              amountPaise: "200000",
              contributedAt: new Date().toISOString(),
            },
          },
        ]),
      }),
    );
    const body = await response.json();
    expect(body.data.results[0]).toMatchObject({
      status: "rejected",
      message: "Only ₹1,000 is left to save for Trip.",
    });
    expect(await savedPaise()).toBe(0n);
  });

  it("takes back savings logged by mistake, once", async () => {
    await save("30000");
    const added = await save("50000");
    const removed = await undo(added.body.data.id);
    expect(removed.status).toBe(200);
    expect(removed.body.data.alreadySavedPaise).toBe("30000");
    expect(await savedPaise()).toBe(30_000n);

    expect((await undo(added.body.data.id)).status).toBe(404);
    expect(await savedPaise()).toBe(30_000n);
  });

  it("does not let anyone else take back the savings", async () => {
    const added = await save("30000");
    const stranger = await prisma.user.create({
      data: { name: "Savings test", email: `${randomUUID()}@example.com` },
    });
    getSession.mockResolvedValue({ user: { id: stranger.id } });
    expect((await undo(added.body.data.id)).status).toBe(404);
    expect(await savedPaise()).toBe(30_000n);
  });
});
