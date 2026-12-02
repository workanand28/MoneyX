import type { PrismaClient } from "@prisma/client";
import { splitBill } from "../src/lib/split";
import { getKolkataDate } from "../src/lib/cycle";

export const DEMO_EMAIL = "demo@moneyx.app";
const FLATMATE_EMAILS = ["rohan.demo@moneyx.app", "asha.demo@moneyx.app"];
const DAY_MS = 24 * 60 * 60 * 1000;

/** Merchant, category slug, rupees, and whether the flat shares it. */
const demoBills: [string, string, number, boolean][] = [
  ["Fresh Mart", "groceries", 640, true],
  ["Cafe Mocha", "dining", 180, false],
  ["City Metro", "transport", 60, false],
  ["Electricity Board", "bills", 1_230, true],
  ["Health Plus", "health", 145, false],
  ["Dosa Corner", "dining", 160, false],
  ["Daily Needs", "groceries", 310, true],
  ["Fibernet", "bills", 799, true],
  ["Movie Time", "entertainment", 250, false],
  ["Auto Stand", "transport", 85, false],
  ["Green Basket", "groceries", 220, false],
  ["Spice House", "dining", 540, true],
  ["Book Nook", "shopping", 299, false],
  ["City Metro", "transport", 60, false],
  ["Corner Store", "groceries", 95, false],
];

type InsightItem = [name: string, rupees: number, qty: number, slug: string];
type InsightBill = {
  merchant: string;
  daysAgo: number;
  items: InsightItem[];
  /** GST included in the total. */
  gst?: { cgst?: number; sgst?: number; igst?: number };
};

/** A grocery run a month apart, with prices that drift as they do. */
const groceryRuns: [
  daysAgo: number,
  butter: number,
  atta: number,
  dal: number,
  onion: number,
  /** Whatever else went in the basket, which differs every time. */
  extra: [name: string, rupees: number],
][] = [
  [182, 265, 245, 165, 40, ["Alphonso mangoes 1kg", 420]],
  [152, 265, 255, 170, 45, ["Bananas 1 dozen", 180]],
  [121, 275, 255, 180, 38, ["Pomegranate 1kg", 760]],
  [91, 275, 265, 176, 32, ["Watermelon", 310]],
  [61, 285, 275, 172, 30, ["Apples 1kg", 545]],
];

const monthly = (
  merchant: string,
  slug: string,
  amounts: number[],
  lastDaysAgo: number,
  gstRate = 18,
): InsightBill[] =>
  amounts.map((rupees, i) => {
    // The listed price includes GST; the bill shows it apart.
    const igst = Math.round((rupees * gstRate) / (100 + gstRate));
    return {
      merchant,
      daysAgo: lastDaysAgo + (amounts.length - 1 - i) * 30,
      items: [[`${merchant} plan`, rupees - igst, 1, slug]],
      gst: { igst },
    };
  });

/**
 * Bills for the Insights screen: items bought again at new prices, charges
 * that repeat (one of which stopped and one that went up), and GST.
 */
const insightBills: InsightBill[] = [
  ...groceryRuns.map(
    ([daysAgo, butter, atta, dal, onion, [extraName, extraRupees]]) => ({
      merchant: "Star Bazaar",
      daysAgo,
      items: [
        ["Amul Butter 500g", butter, 1, "groceries"],
        ["Aashirvaad Atta 5kg", atta, 1, "groceries"],
        ["Toor Dal 1kg", dal, 2, "groceries"],
        ["Onion 1kg", onion, 3, "groceries"],
        ["Tata Salt 1kg", 28, 1, "groceries"],
        [extraName, extraRupees, 1, "groceries"],
      ] satisfies InsightItem[],
      // Butter carries 12% GST; the staples none.
      gst: {
        cgst: Math.round((butter * 6) / 112),
        sgst: Math.round((butter * 6) / 112),
      },
    }),
  ),
  ...monthly("Netflix", "entertainment", [649, 649, 649, 649, 649], 27),
  ...monthly("Spotify", "entertainment", [119, 119, 119, 119, 139], 25),
  ...monthly("Cult Fit", "health", [1_500, 1_500, 1_500], 100),
  {
    merchant: "Croma",
    daysAgo: 70,
    items: [["Boat Airdopes 141", 1_499, 1, "shopping"]],
    gst: { igst: 229 },
  },
  {
    merchant: "Barbeque Nation",
    daysAgo: 40,
    items: [["Veg buffet", 1_000, 2, "dining"]],
    gst: { cgst: 50, sgst: 50 },
  },
];

/** The Insights bills as rows, dated back from `now`. */
export function demoInsightBills(now: Date) {
  return insightBills.map((entry, index) => {
    const date = getKolkataDate(
      new Date(now.getTime() - entry.daysAgo * DAY_MS),
    );
    const items = entry.items.map(([name, rupees, qty, slug]) => ({
      name,
      qty,
      unitPricePaise: BigInt(rupees) * 100n,
      amountPaise: BigInt(rupees * qty) * 100n,
      slug,
    }));
    const charges = Object.entries(entry.gst ?? {}).map(([kind, rupees]) => ({
      kind,
      amountPaise: BigInt(rupees) * 100n,
    }));
    return {
      clientId: `demo-insight-${index}`,
      merchant: entry.merchant,
      billDate: new Date(`${date}T00:00:00.000Z`),
      totalPaise: [...items, ...charges].reduce(
        (sum, { amountPaise }) => sum + amountPaise,
        0n,
      ),
      items,
      charges,
    };
  });
}

/**
 * A demo account with a PS5 goal, a flat group, 30 bills across this month
 * and the last, and half a year of bills for Insights. Running it again
 * replaces only the demo's own records.
 */
export async function seedDemo(prisma: PrismaClient, now = new Date()) {
  const categories = new Map(
    (await prisma.category.findMany()).map(({ slug, id }) => [slug, id]),
  );
  const saveUser = (email: string, name: string, upiVpa: string | null) =>
    prisma.user.upsert({
      where: { email },
      update: { name, emailVerified: true },
      create: {
        email,
        name,
        emailVerified: true,
        profile: {
          create: { monthlyIncomePaise: 500_000n, cycleDay: 1, upiVpa },
        },
      },
    });
  const demo = await saveUser(DEMO_EMAIL, "MoneyX Demo", "demo@upi");
  const rohan = await saveUser(FLATMATE_EMAILS[0]!, "Rohan", "rohan@upi");
  const asha = await saveUser(FLATMATE_EMAILS[1]!, "Asha", "asha@upi");
  await prisma.profile.upsert({
    where: { userId: demo.id },
    update: { monthlyIncomePaise: 500_000n, cycleDay: 1 },
    create: { userId: demo.id, monthlyIncomePaise: 500_000n, cycleDay: 1 },
  });

  // Deleting a bill or group also removes its items, shares and splits.
  await prisma.bill.deleteMany({
    where: { userId: demo.id, clientId: { startsWith: "demo-bill-" } },
  });
  await prisma.group.deleteMany({
    where: { createdById: demo.id, clientId: "demo-flat" },
  });
  const group = await prisma.group.create({
    data: {
      clientId: "demo-flat",
      createdById: demo.id,
      name: "Flat 4B",
      type: "flat",
      members: {
        create: [demo, rohan, asha].map(({ id }) => ({ userId: id })),
      },
    },
  });

  for (let index = 0; index < demoBills.length * 2; index += 1) {
    const [merchant, slug, rupees, shared] =
      demoBills[index % demoBills.length]!;
    // Every other day back from today, so both cycles have bills.
    const billDate = getKolkataDate(
      new Date(now.getTime() - index * 2 * DAY_MS),
    );
    const totalPaise = BigInt(rupees) * 100n;
    const shares: Record<string, bigint> = shared
      ? splitBill({
          members: [demo, rohan, asha].map(({ id }) => ({ id })),
          payerId: demo.id,
          mode: "equal",
          items: [
            {
              id: "item",
              amountPaise: totalPaise,
              categoryId: categories.get(slug) ?? null,
            },
          ],
          charges: [],
        }).shares
      : { [demo.id]: totalPaise };
    const bill = await prisma.bill.create({
      data: {
        clientId: `demo-bill-${index}`,
        userId: demo.id,
        merchant,
        billDate: new Date(`${billDate}T00:00:00.000Z`),
        source: "manual",
        totalPaise,
        items: {
          create: {
            name: merchant,
            unitPricePaise: totalPaise,
            amountPaise: totalPaise,
            categoryId: categories.get(slug) ?? null,
          },
        },
      },
    });
    const split = shared
      ? await prisma.billSplit.create({
          data: {
            billId: bill.id,
            groupId: group.id,
            payerId: demo.id,
            mode: "equal",
          },
        })
      : null;
    await prisma.share.createMany({
      data: Object.entries(shares).map(([userId, sharePaise]) => ({
        billId: bill.id,
        userId,
        sharePaise,
        splitId: split?.id ?? null,
      })),
    });
  }

  await prisma.bill.deleteMany({
    where: { userId: demo.id, clientId: { startsWith: "demo-insight-" } },
  });
  for (const row of demoInsightBills(now)) {
    await prisma.bill.create({
      data: {
        clientId: row.clientId,
        userId: demo.id,
        merchant: row.merchant,
        billDate: row.billDate,
        source: "manual",
        totalPaise: row.totalPaise,
        items: {
          create: row.items.map(({ slug, ...item }) => ({
            ...item,
            categoryId: categories.get(slug) ?? null,
          })),
        },
        charges: { create: row.charges },
        shares: { create: { userId: demo.id, sharePaise: row.totalPaise } },
      },
    });
  }

  await prisma.goal.deleteMany({
    where: { userId: demo.id, clientId: "demo-ps5" },
  });
  await prisma.goal.create({
    data: {
      clientId: "demo-ps5",
      userId: demo.id,
      name: "PS5",
      targetPaise: 6_999_000n,
      targetMonths: 6,
      priority: 1,
      alreadySavedPaise: 300_000n,
      contributions: {
        create: {
          clientId: "demo-contribution",
          userId: demo.id,
          amountPaise: 300_000n,
          contributedAt: now,
        },
      },
    },
  });
  return { userId: demo.id, groupId: group.id };
}
