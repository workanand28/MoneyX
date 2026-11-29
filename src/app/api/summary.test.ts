import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { testDatabaseUrl } from "@/test/database";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  sendNotification: vi.fn(),
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("web-push", () => ({
  sendNotification: mocks.sendNotification,
}));

import { prisma } from "@/lib/prisma";
import { POST as runReminders } from "./cron/reminders/route";
import { GET as getSummary } from "./summary/route";
import { GET as getPdf } from "./summary/pdf/route";

const at = (query = "") => new Request(`http://localhost/api/summary${query}`);

const remind = (authorization?: string) =>
  runReminders(
    new Request("http://localhost/api/cron/reminders", {
      method: "POST",
      headers: authorization ? { authorization } : {},
    }),
  );

describe("summary request checks", () => {
  it("requires a session and a valid cycle", async () => {
    mocks.getSession.mockResolvedValue(null);
    expect((await getSummary(at())).status).toBe(401);
    expect((await getPdf(at())).status).toBe(401);
    mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
    expect((await getSummary(at("?cycle=2026-13"))).status).toBe(422);
  });

  it("protects the reminder trigger", async () => {
    expect((await remind("Bearer ")).status).toBe(503);
    vi.stubEnv("CRON_SECRET", "cron-secret");
    expect((await remind()).status).toBe(401);
    expect((await remind("Bearer wrong")).status).toBe(401);
    vi.stubEnv("VAPID_PUBLIC_KEY", "");
    expect((await remind("Bearer cron-secret")).status).toBe(503);
    vi.unstubAllEnvs();
  });
});

describe.skipIf(!testDatabaseUrl)(
  "summary and reminders (real Postgres)",
  () => {
    const ids: Record<"me" | "rohan" | "asha", string> = {
      me: "",
      rohan: "",
      asha: "",
    };

    beforeAll(async () => {
      // 09:00 IST on 29 Nov 2026; the cycle ends tomorrow, on the 30th.
      vi.useFakeTimers({
        toFake: ["Date"],
        now: new Date("2026-11-29T03:30:00.000Z"),
      });
      for (const name of ["me", "rohan", "asha"] as const) {
        const user = await prisma.user.create({
          data: {
            name: `Summary test ${name}`,
            email: `${randomUUID()}@example.com`,
            profile: {
              create: { monthlyIncomePaise: 5_000_000n, cycleDay: 1 },
            },
          },
        });
        ids[name] = user.id;
      }
      const bill = async (
        userId: string,
        merchant: string,
        date: string,
        shares: Record<string, bigint>,
      ) => {
        const totalPaise = Object.values(shares).reduce((a, b) => a + b, 0n);
        return prisma.bill.create({
          data: {
            clientId: randomUUID(),
            userId,
            merchant,
            billDate: new Date(`${date}T00:00:00.000Z`),
            source: "photo",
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
        });
      };
      await bill(ids.me, "Solo", "2026-11-01", { [ids.me]: 10_001n });
      await bill(ids.me, "Last cycle", "2026-10-31", { [ids.me]: 5_000n });
      const group = await prisma.group.create({
        data: {
          clientId: randomUUID(),
          createdById: ids.me,
          name: "Flat",
          type: "flat",
          members: { create: Object.values(ids).map((userId) => ({ userId })) },
        },
      });
      const split = async (
        payerId: string,
        merchant: string,
        shares: Record<string, bigint>,
      ) => {
        const { id } = await bill(payerId, merchant, "2026-11-30", shares);
        const { id: splitId } = await prisma.billSplit.create({
          data: { groupId: group.id, billId: id, payerId, mode: "shares" },
        });
        await prisma.share.updateMany({
          where: { billId: id },
          data: { splitId },
        });
      };
      // Rohan owes me ₹450, and owes Asha ₹900, which is not mine to collect.
      await split(ids.me, "Dinner", {
        [ids.me]: 45_000n,
        [ids.rohan]: 45_000n,
      });
      await split(ids.asha, "Rent", { [ids.rohan]: 90_000n });
      await prisma.goal.create({
        data: {
          clientId: randomUUID(),
          userId: ids.me,
          name: "PS5",
          targetPaise: 6_999_000n,
          plannedMonthlyPaise: 700_000n,
          contributions: {
            create: {
              clientId: randomUUID(),
              userId: ids.me,
              amountPaise: 200_000n,
              contributedAt: new Date("2026-11-20T06:30:00.000Z"),
            },
          },
        },
      });
      mocks.getSession.mockResolvedValue({ user: { id: ids.me } });
    });

    afterAll(async () => {
      vi.useRealTimers();
      vi.unstubAllEnvs();
      await prisma.user.deleteMany({
        where: { name: { startsWith: "Summary test" } },
      });
      await prisma.$disconnect();
    });

    it("ties the cycle total to the user's shares in the database", async () => {
      const { data } = await (await getSummary(at("?cycle=2026-11"))).json();
      const shares = await prisma.share.aggregate({
        where: {
          userId: ids.me,
          bill: {
            billDate: {
              gte: new Date("2026-11-01T00:00:00.000Z"),
              lt: new Date("2026-12-01T00:00:00.000Z"),
            },
          },
        },
        _sum: { sharePaise: true },
      });
      expect(data.spendPaise).toBe("55001");
      expect(data.spendPaise).toBe(String(shares._sum.sharePaise));
      expect(data.previousSpendPaise).toBe("5000");
      expect(data.contributedPaise).toBe("200000");
      expect(data.owedToYou).toMatchObject([
        { name: "Summary test rohan", amountPaise: "45000" },
      ]);
      expect(data.owedByYou).toEqual([]);

      const october = await (await getSummary(at("?cycle=2026-10"))).json();
      expect(october.data).toMatchObject({
        spendPaise: "5000",
        isCurrentCycle: false,
      });
    });

    it("exports the same cycle as a PDF", async () => {
      const response = await getPdf(at("?cycle=2026-10"));
      expect(response.headers.get("content-type")).toBe("application/pdf");
      expect(response.headers.get("content-disposition")).toContain(
        "moneyx-summary-2026-10.pdf",
      );
      const bytes = new Uint8Array(await response.arrayBuffer());
      expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    });

    it("asks for onboarding before a summary", async () => {
      mocks.getSession.mockResolvedValueOnce({ user: { id: "nobody" } });
      expect((await getSummary(at())).status).toBe(409);
    });

    it("sends the day's reminders and forgets expired devices", async () => {
      vi.stubEnv("CRON_SECRET", "cron-secret");
      vi.stubEnv("VAPID_PUBLIC_KEY", "public");
      vi.stubEnv("VAPID_PRIVATE_KEY", "private");
      vi.stubEnv("VAPID_SUBJECT", "mailto:a@example.com");
      const base = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;
      await prisma.pushSubscription.createMany({
        data: ["old", "phone"].map((device) => ({
          userId: ids.me,
          endpoint: `${base}/${device}`,
          p256dh: "key",
          auth: "auth",
        })),
      });
      mocks.sendNotification.mockImplementation(async ({ endpoint }) => {
        if (endpoint.endsWith("/old")) {
          throw Object.assign(new Error("gone"), { statusCode: 410 });
        }
      });

      const { data } = await (await remind("Bearer cron-secret")).json();
      expect(data.removed).toBe(1);
      const titles = mocks.sendNotification.mock.calls
        .filter(([{ endpoint }]) => endpoint === `${base}/phone`)
        .map(([, payload]) => JSON.parse(payload).title);
      expect(titles).toEqual([
        "Your cycle ends tomorrow",
        "PS5 contribution due",
        "Summary test rohan owes you ₹450",
      ]);
      const left = await prisma.pushSubscription.findMany({
        where: { userId: ids.me },
      });
      expect(left.map(({ endpoint }) => endpoint)).toEqual([`${base}/phone`]);
    });
  },
);
