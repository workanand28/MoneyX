import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { testDatabaseUrl } from "@/test/database";

const getSession = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession } } }));

import { createGroupInviteToken } from "@/lib/groups/invite";
import { prisma } from "@/lib/prisma";

const apiRoot = fileURLToPath(new URL(".", import.meta.url));

type World = Awaited<ReturnType<typeof createWorld>>;
type Row = {
  method: string;
  path: string;
  params?: (world: World) => Record<string, string>;
  query?: (world: World) => string;
  body?: (world: World) => unknown;
  /** The status for the owner, and for a signed-in stranger. */
  owner: number;
  other: number;
};

const bill = (merchant: string) => ({
  clientId: randomUUID(),
  merchant,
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
});

/** Everything one owner can have, shared with one group mate. */
async function createWorld() {
  // Rendered by any response that leaks it.
  const marker = `private-${randomUUID()}`;
  const [owner, mate, other] = await Promise.all(
    ["owner", "mate", "other"].map((role) =>
      prisma.user.create({
        data: {
          name: `Authz ${role} ${marker}`,
          email: `${randomUUID()}@example.com`,
          profile: {
            create: { monthlyIncomePaise: 500_000n, upiVpa: `${role}@upi` },
          },
        },
      }),
    ),
  );
  const saved = (
    userId: string,
    shares: Record<string, bigint>,
    totalPaise: bigint,
  ) =>
    prisma.bill.create({
      data: {
        clientId: randomUUID(),
        userId,
        merchant: marker,
        billDate: new Date("2026-11-20T00:00:00.000Z"),
        source: "manual",
        totalPaise,
        items: {
          create: {
            name: "Thing",
            unitPricePaise: totalPaise,
            amountPaise: totalPaise,
          },
        },
        shares: {
          create: Object.entries(shares).map(([id, sharePaise]) => ({
            userId: id,
            sharePaise,
          })),
        },
      },
      include: { items: true },
    });
  const group = await prisma.group.create({
    data: {
      clientId: randomUUID(),
      createdById: owner!.id,
      name: marker,
      type: "flat",
      members: {
        create: [{ userId: owner!.id }, { userId: mate!.id }],
      },
    },
  });
  const ownBill = await saved(owner!.id, { [owner!.id]: 100n }, 100n);
  // The mate paid, so the owner owes them and can settle up.
  const owedBill = await saved(mate!.id, { [owner!.id]: 5_000n }, 5_000n);
  const split = async (billId: string, payerId: string) => {
    const { id } = await prisma.billSplit.create({
      data: { groupId: group.id, billId, payerId, mode: "equal" },
    });
    await prisma.share.updateMany({
      where: { billId },
      data: { splitId: id },
    });
  };
  await split(owedBill.id, mate!.id);
  const splitBill = await saved(owner!.id, { [owner!.id]: 100n }, 100n);
  await split(splitBill.id, owner!.id);
  const goal = await prisma.goal.create({
    data: {
      clientId: randomUUID(),
      userId: owner!.id,
      name: marker,
      targetPaise: 6_999_000n,
      targetMonths: 6,
    },
  });
  const income = await prisma.extraIncome.create({
    data: {
      clientId: randomUUID(),
      userId: owner!.id,
      description: marker,
      amountPaise: 100n,
    },
  });
  const customCategory = await prisma.category.create({
    data: {
      userId: owner!.id,
      name: marker,
      slug: `custom-${randomUUID()}`,
      keywords: [],
    },
  });
  const endpoint = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;
  await prisma.pushSubscription.create({
    data: { userId: owner!.id, endpoint, p256dh: "a", auth: "b" },
  });
  return {
    marker,
    owner: owner!,
    mate: mate!,
    other: other!,
    group,
    ownBill,
    splitBill,
    goal,
    income,
    customCategory,
    endpoint,
  };
}

async function withSettlement(world: World) {
  return prisma.settlement.create({
    data: {
      clientId: randomUUID(),
      groupId: world.group.id,
      userId: world.owner.id,
      toUserId: world.mate.id,
      amountPaise: 100n,
    },
  });
}

const groupParams = (world: World) => ({ groupId: world.group.id });
const goalParams = (world: World) => ({ goalId: world.goal.id });
const settlementParams = async (world: World) => ({
  groupId: world.group.id,
  settlementId: (await withSettlement(world)).id,
});

// Missing and not-owned records answer alike, so either 403 or 404 is safe as
// long as it never depends on whether the record exists.
const rows: (Omit<Row, "params"> & {
  params?: (
    world: World,
  ) => Record<string, string> | Promise<Record<string, string>>;
})[] = [
  // Collections and settings: everyone reaches only their own.
  { method: "GET", path: "bills", owner: 200, other: 200 },
  {
    method: "POST",
    path: "bills",
    body: () => bill("New"),
    owner: 201,
    other: 201,
  },
  { method: "GET", path: "goals", owner: 200, other: 200 },
  {
    method: "POST",
    path: "goals",
    body: () => ({
      clientId: randomUUID(),
      name: "New",
      targetPaise: "100",
      alreadySavedPaise: "0",
      priority: 1,
      targetMonths: 6,
    }),
    owner: 201,
    other: 201,
  },
  { method: "GET", path: "groups", owner: 200, other: 200 },
  {
    method: "POST",
    path: "groups",
    body: () => ({ clientId: randomUUID(), name: "New", type: "flat" }),
    owner: 201,
    other: 201,
  },
  { method: "GET", path: "income", owner: 200, other: 200 },
  {
    method: "POST",
    path: "income",
    body: () => ({
      clientId: randomUUID(),
      description: "New",
      amountPaise: "100",
    }),
    owner: 201,
    other: 201,
  },
  { method: "GET", path: "me", owner: 200, other: 200 },
  {
    method: "PATCH",
    path: "me",
    body: () => ({ monthlyIncomePaise: "100", cycleDay: 1 }),
    owner: 200,
    other: 200,
  },
  {
    method: "PATCH",
    path: "me/upi-vpa",
    body: () => ({ upiVpa: "someone@upi" }),
    owner: 200,
    other: 200,
  },
  { method: "GET", path: "summary", owner: 200, other: 200 },
  { method: "GET", path: "summary/pdf", owner: 200, other: 200 },
  { method: "GET", path: "sync", owner: 200, other: 200 },
  {
    method: "POST",
    path: "categories",
    body: () => ({ name: `Pet care ${randomUUID().slice(0, 8)}` }),
    owner: 201,
    other: 201,
  },
  {
    method: "DELETE",
    path: "categories/[categoryId]",
    params: (world) => ({ categoryId: world.customCategory.id }),
    owner: 200,
    other: 404,
  },
  { method: "POST", path: "sync", body: () => [], owner: 200, other: 200 },
  {
    method: "POST",
    path: "categorization",
    body: () => ({ itemName: "Milk", categoryId: null }),
    owner: 200,
    other: 200,
  },
  {
    method: "POST",
    path: "afford-check",
    body: () => ({ pricePaise: "100" }),
    owner: 200,
    other: 200,
  },
  {
    method: "POST",
    path: "planner/simulate",
    body: () => ({ name: "New", targetPaise: "100", months: 6 }),
    owner: 200,
    other: 200,
  },
  {
    method: "POST",
    path: "push/subscribe",
    body: () => ({
      endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`,
      keys: { p256dh: "a", auth: "b" },
    }),
    owner: 201,
    other: 201,
  },
  {
    // Answers alike either way; the database check below is what matters.
    method: "DELETE",
    path: "push/subscribe",
    body: (world) => ({ endpoint: world.endpoint }),
    owner: 200,
    other: 200,
  },
  // Holding a valid invite is the authorization.
  {
    method: "POST",
    path: "groups/join",
    body: (world) => ({ token: createGroupInviteToken(world.group.id) }),
    owner: 200,
    other: 200,
  },
  // Records with one owner.
  {
    method: "GET",
    path: "bills/[id]",
    params: (world) => ({ id: world.ownBill.id }),
    owner: 200,
    other: 403,
  },
  {
    method: "PATCH",
    path: "bills/[id]",
    params: (world) => ({ id: world.ownBill.id }),
    body: () => ({ merchant: "Changed" }),
    owner: 200,
    other: 403,
  },
  {
    method: "DELETE",
    path: "bills/[id]",
    params: (world) => ({ id: world.ownBill.id }),
    owner: 200,
    other: 403,
  },
  {
    method: "GET",
    path: "goals/[goalId]",
    params: goalParams,
    owner: 200,
    other: 404,
  },
  {
    method: "PATCH",
    path: "goals/[goalId]",
    params: goalParams,
    body: () => ({ name: "Changed" }),
    owner: 200,
    other: 404,
  },
  {
    method: "DELETE",
    path: "goals/[goalId]",
    params: goalParams,
    owner: 200,
    other: 404,
  },
  {
    method: "POST",
    path: "goals/[goalId]/contributions",
    params: goalParams,
    body: () => ({ clientId: randomUUID(), amountPaise: "100" }),
    owner: 201,
    other: 404,
  },
  {
    method: "DELETE",
    path: "goals/[goalId]/contributions/[contributionId]",
    params: async (world) => {
      const contribution = await prisma.contribution.create({
        data: {
          clientId: randomUUID(),
          userId: world.owner.id,
          goalId: world.goal.id,
          amountPaise: 100n,
        },
      });
      return { goalId: world.goal.id, contributionId: contribution.id };
    },
    owner: 200,
    other: 404,
  },
  {
    method: "GET",
    path: "goals/[goalId]/instruments",
    params: goalParams,
    owner: 200,
    other: 404,
  },
  {
    method: "DELETE",
    path: "income/[incomeId]",
    params: (world) => ({ incomeId: world.income.id }),
    owner: 200,
    other: 404,
  },
  // Records shared by a group's members.
  {
    method: "GET",
    path: "groups/[groupId]/balances",
    params: groupParams,
    owner: 200,
    other: 403,
  },
  {
    method: "POST",
    path: "groups/[groupId]/invite",
    params: groupParams,
    owner: 200,
    other: 403,
  },
  {
    method: "DELETE",
    path: "groups/[groupId]/invite",
    params: groupParams,
    owner: 200,
    other: 403,
  },
  {
    // The owner created the group, so may remove the mate.
    method: "DELETE",
    path: "groups/[groupId]/members/[userId]",
    params: (world) => ({ groupId: world.group.id, userId: world.mate.id }),
    owner: 200,
    other: 404,
  },
  {
    // The owner still owes money, so they may not leave yet.
    method: "DELETE",
    path: "groups/[groupId]/members/me",
    params: groupParams,
    owner: 409,
    other: 404,
  },
  {
    method: "PUT",
    path: "groups/[groupId]/rules",
    params: groupParams,
    body: () => ({ rules: [] }),
    owner: 200,
    other: 403,
  },
  {
    method: "POST",
    path: "groups/[groupId]/split",
    params: groupParams,
    body: (world) => ({ billId: world.ownBill.id, mode: "equal" }),
    owner: 200,
    other: 403,
  },
  {
    method: "DELETE",
    path: "groups/[groupId]/split",
    params: groupParams,
    query: (world) => `?billId=${world.splitBill.id}`,
    owner: 200,
    other: 403,
  },
  {
    method: "POST",
    path: "groups/[groupId]/settlements",
    params: groupParams,
    body: (world) => ({
      clientId: randomUUID(),
      toUserId: world.mate.id,
      amountPaise: "100",
    }),
    owner: 201,
    other: 403,
  },
  {
    method: "DELETE",
    path: "groups/[groupId]/settlements/[settlementId]",
    params: settlementParams,
    owner: 200,
    other: 403,
  },
  {
    method: "POST",
    path: "groups/[groupId]/settlements/[settlementId]/confirm",
    params: settlementParams,
    owner: 200,
    other: 404,
  },
];

// Not for users: one is public, the other has its own secret (summary.test.ts).
const otherRoutes = ["GET push/key", "POST cron/reminders"];

function findRoutes(directory = ""): string[] {
  return readdirSync(apiRoot + directory, { withFileTypes: true }).flatMap(
    (entry) => {
      const path = directory ? `${directory}/${entry.name}` : entry.name;
      if (entry.isDirectory()) return findRoutes(path);
      if (entry.name !== "route.ts") return [];
      const source = readFileSync(apiRoot + path, "utf8");
      return [...source.matchAll(/export async function ([A-Z]+)\(/g)].map(
        ([, method]) => `${method} ${directory}`,
      );
    },
  );
}

type Handler = (
  request: Request,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>;

const modules = import.meta.glob<Record<string, Handler>>("./**/route.ts");

async function call(row: (typeof rows)[number], world: World) {
  const handlers = await modules[`./${row.path}/route.ts`]!();
  const params = (await row.params?.(world)) ?? {};
  return handlers[row.method]!(
    new Request(`http://localhost/api/${row.path}${row.query?.(world) ?? ""}`, {
      method: row.method,
      ...(row.body ? { body: JSON.stringify(row.body(world)) } : {}),
    }),
    { params: Promise.resolve(params) },
  );
}

describe("authorization matrix", () => {
  it("covers every API route and method", () => {
    expect(
      [
        ...rows.map(({ method, path }) => `${method} ${path}`),
        ...otherRoutes,
      ].sort(),
    ).toEqual(findRoutes().sort());
  });

  describe.skipIf(!testDatabaseUrl)("with real Postgres", () => {
    beforeAll(() => {
      vi.stubEnv("INVITE_TOKEN_SECRET", "authz-test-secret-at-least-32-chars!");
    });

    afterAll(async () => {
      vi.unstubAllEnvs();
      await prisma.user.deleteMany({
        where: { name: { startsWith: "Authz " } },
      });
      await prisma.$disconnect();
    });

    it.each(rows.map((row) => [`${row.method} ${row.path}`, row] as const))(
      "%s",
      async (_name, row) => {
        const world = await createWorld();

        getSession.mockResolvedValue(null);
        expect((await call(row, world)).status, "logged out").toBe(401);

        getSession.mockResolvedValue({ user: { id: world.other.id } });
        const strangers = await call(row, world);
        expect(strangers.status, "other user").toBe(row.other);
        if (row.path !== "groups/join" && row.path !== "me") {
          expect(
            await strangers.text(),
            "leaks the owner's data",
          ).not.toContain(world.marker);
        }
        // Nothing of the owner's changed on the stranger's account.
        const [
          savedBill,
          savedGoal,
          subscription,
          income,
          settlements,
          customCategory,
        ] = await Promise.all([
          prisma.bill.findUnique({ where: { id: world.ownBill.id } }),
          prisma.goal.findUnique({ where: { id: world.goal.id } }),
          prisma.pushSubscription.findUnique({
            where: { endpoint: world.endpoint },
          }),
          prisma.extraIncome.findUnique({ where: { id: world.income.id } }),
          prisma.settlement.findMany({
            where: { groupId: world.group.id },
          }),
          prisma.category.findUnique({
            where: { id: world.customCategory.id },
          }),
        ]);
        expect(customCategory?.userId).toBe(world.owner.id);
        expect(savedBill?.merchant).toBe(world.marker);
        expect(savedGoal).toMatchObject({
          name: world.marker,
          alreadySavedPaise: 0n,
        });
        expect(subscription?.userId).toBe(world.owner.id);
        expect(income?.description).toBe(world.marker);
        for (const settlement of settlements) {
          expect(settlement).toMatchObject({
            status: "pending",
            senderConfirmedAt: null,
            recipientConfirmedAt: null,
          });
        }

        // A fresh one, since the stranger may have left a pending record.
        const ownWorld = await createWorld();
        getSession.mockResolvedValue({ user: { id: ownWorld.owner.id } });
        const own = await call(row, ownWorld);
        expect(own.status, `owner: ${await own.clone().text()}`).toBe(
          row.owner,
        );
      },
    );
  });
});
