import { afterAll, describe, expect, it } from "vitest";
import { testDatabaseUrl } from "@/test/database";
import { prisma } from "@/lib/prisma";
import { loadMonthEndSummary } from "@/lib/summary-data";
import { buildPriceWatch, detectRecurring, summarizeGst } from "@/lib/insights";
import { DEMO_EMAIL, demoInsightBills, seedDemo } from "./demo-data";

describe("demo insight bills", () => {
  const now = new Date("2026-11-30T06:30:00.000Z");
  const bills = demoInsightBills(now).map(({ items, ...bill }) => ({
    ...bill,
    id: bill.clientId,
    items: items.map(({ slug, ...item }) => ({ ...item, categoryName: slug })),
  }));

  it("add up, so the bill screens accept them", () => {
    for (const bill of demoInsightBills(now)) {
      const parts = [...bill.items, ...bill.charges];
      expect(
        parts.reduce((sum, { amountPaise }) => sum + amountPaise, 0n),
      ).toBe(bill.totalPaise);
    }
  });

  it("fill every Insights section", () => {
    const watch = buildPriceWatch(bills);
    expect(watch.basketChangePercent).toBeGreaterThan(0);
    expect(watch.items.map(({ name }) => name)).toContain("Amul Butter 500g");

    const radar = detectRecurring(bills, now);
    const active = radar.items.filter(({ active }) => active);
    expect(active.map(({ merchant }) => merchant)).toEqual(
      expect.arrayContaining(["Netflix", "Spotify"]),
    );
    expect(
      radar.items.find(({ merchant }) => merchant === "Cult Fit")?.active,
    ).toBe(false);
    expect(radar.upcoming.map(({ merchant }) => merchant)).toContain("Netflix");
    // A grocery run is shopping, not a subscription.
    expect(radar.items.map(({ merchant }) => merchant)).not.toContain(
      "Star Bazaar",
    );

    expect(summarizeGst(bills, now).totalPaise).toBeGreaterThan(0n);
  });
});

describe.skipIf(!testDatabaseUrl)("demo data (real Postgres)", () => {
  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { endsWith: "demo@moneyx.app" } },
    });
    await prisma.$disconnect();
  });

  it("seeds a usable account, and replaces it when run again", async () => {
    const now = new Date("2026-11-30T06:30:00.000Z");
    await seedDemo(prisma, now);
    const { userId, groupId } = await seedDemo(prisma, now);
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: DEMO_EMAIL },
      include: {
        bills: { include: { shares: true } },
        goals: true,
        groupMemberships: true,
      },
    });
    expect(user.id).toBe(userId);
    expect(
      user.bills.filter(({ clientId }) => clientId.startsWith("demo-bill-")),
    ).toHaveLength(30);
    expect(user.bills).toHaveLength(30 + demoInsightBills(now).length);
    for (const bill of user.bills) {
      const total = bill.shares.reduce((sum, row) => sum + row.sharePaise, 0n);
      expect(total).toBe(bill.totalPaise);
    }
    expect(user.goals.map(({ name }) => name)).toEqual(["PS5"]);
    expect(user.groupMemberships.map((row) => row.groupId)).toEqual([groupId]);

    const summary = await loadMonthEndSummary(userId, { now });
    expect(summary!.spendPaise).toBeGreaterThan(0n);
    expect(summary!.previousSpendPaise).toBeGreaterThan(0n);
    expect(summary!.owedToYou.map(({ name }) => name).sort()).toEqual([
      "Asha",
      "Rohan",
    ]);
  });
});
