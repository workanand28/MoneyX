import { randomUUID } from "node:crypto";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { testDatabaseUrl } from "@/test/database";

const getSession = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession } } }));

import { createGroupInviteToken } from "@/lib/groups/invite";
import { prisma } from "@/lib/prisma";
import { DELETE as removeMember } from "./groups/[groupId]/members/[userId]/route";
import { POST as join } from "./groups/join/route";

describe.skipIf(!testDatabaseUrl)(
  "removing a group member (real Postgres)",
  () => {
    let creatorId = "";
    let mateId = "";
    let strangerId = "";
    let groupId = "";
    let strangerBillId = "";

    const as = (userId: string) =>
      getSession.mockResolvedValue({ user: { id: userId } });
    const remove = async (userId: string) => {
      const response = await removeMember(new Request("http://localhost/api"), {
        params: Promise.resolve({ groupId, userId }),
      });
      return { status: response.status, body: await response.json() };
    };
    const user = async () =>
      (
        await prisma.user.create({
          data: { name: "Removal test", email: `${randomUUID()}@example.com` },
        })
      ).id;

    beforeAll(() => {
      vi.stubEnv(
        "INVITE_TOKEN_SECRET",
        "removal-test-secret-at-least-32-chars",
      );
    });

    beforeEach(async () => {
      creatorId = await user();
      mateId = await user();
      strangerId = await user();
      const group = await prisma.group.create({
        data: {
          clientId: randomUUID(),
          createdById: creatorId,
          name: "Flat",
          type: "flat",
          members: {
            create: [
              { userId: creatorId },
              { userId: mateId },
              { userId: strangerId },
            ],
          },
        },
      });
      groupId = group.id;
      // The stranger split a made-up bill onto everyone.
      const bill = await prisma.bill.create({
        data: {
          clientId: randomUUID(),
          userId: strangerId,
          merchant: "Made up",
          billDate: new Date("2026-12-01T00:00:00.000Z"),
          source: "manual",
          totalPaise: 90_000n,
          items: {
            create: {
              name: "Party",
              unitPricePaise: 90_000n,
              amountPaise: 90_000n,
            },
          },
        },
      });
      strangerBillId = bill.id;
      const split = await prisma.billSplit.create({
        data: { groupId, billId: bill.id, payerId: strangerId, mode: "equal" },
      });
      await prisma.share.createMany({
        data: [creatorId, mateId, strangerId].map((userId) => ({
          billId: bill.id,
          userId,
          sharePaise: 30_000n,
          splitId: split.id,
        })),
      });
    });

    afterAll(async () => {
      vi.unstubAllEnvs();
      await prisma.user.deleteMany({ where: { name: "Removal test" } });
      await prisma.$disconnect();
    });

    it("removes them, undoes their splits and turns off old links", async () => {
      const oldLink = createGroupInviteToken(groupId, 0);
      as(creatorId);
      const removed = await remove(strangerId);
      expect(removed.status).toBe(200);
      expect(removed.body.data).toEqual({ removed: true, undoneSplits: 1 });

      expect(
        await prisma.groupMember.count({
          where: { groupId, userId: strangerId },
        }),
      ).toBe(0);
      expect(
        await prisma.share.findMany({
          where: { billId: strangerBillId },
          select: { userId: true, sharePaise: true },
        }),
      ).toEqual([{ userId: strangerId, sharePaise: 90_000n }]);
      expect(await prisma.billSplit.count({ where: { groupId } })).toBe(0);

      as(strangerId);
      const rejoin = await join(
        new Request("http://localhost/api/groups/join", {
          method: "POST",
          body: JSON.stringify({ token: oldLink }),
        }),
      );
      expect(rejoin.status).toBe(410);
    });

    it("lets only the creator remove members", async () => {
      as(mateId);
      expect((await remove(strangerId)).status).toBe(403);
      as(creatorId);
      expect((await remove(creatorId)).status).toBe(422);
    });

    it("keeps the bills of someone payments were already made with", async () => {
      await prisma.settlement.create({
        data: {
          clientId: randomUUID(),
          groupId,
          userId: mateId,
          toUserId: strangerId,
          amountPaise: 30_000n,
          status: "settled",
        },
      });
      as(creatorId);
      const refused = await remove(strangerId);
      expect(refused.status).toBe(409);
      expect(refused.body.error.code).toBe("SETTLED_PAYMENTS");
      expect(
        await prisma.groupMember.count({
          where: { groupId, userId: strangerId },
        }),
      ).toBe(1);
    });
  },
);
