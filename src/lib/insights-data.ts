import { prisma } from "./prisma";
import {
  buildPriceWatch,
  detectRecurring,
  insightWindowStart,
  summarizeGst,
  type InsightBill,
} from "./insights";

/**
 * The bills a user recorded themselves in the insight window. Bills a group
 * member recorded are left out: their items and GST are that member's.
 */
export async function loadInsightBills(
  userId: string,
  now = new Date(),
): Promise<InsightBill[]> {
  const bills = await prisma.bill.findMany({
    where: { userId, billDate: { gte: insightWindowStart(now) } },
    orderBy: { billDate: "asc" },
    select: {
      id: true,
      merchant: true,
      billDate: true,
      totalPaise: true,
      items: {
        select: {
          name: true,
          qty: true,
          unitPricePaise: true,
          amountPaise: true,
          category: { select: { name: true } },
        },
      },
      charges: { select: { kind: true, amountPaise: true } },
    },
  });
  return bills.map(({ items, ...bill }) => ({
    ...bill,
    items: items.map(({ category, ...item }) => ({
      ...item,
      categoryName: category?.name ?? null,
    })),
  }));
}

export async function loadInsights(userId: string, now = new Date()) {
  const bills = await loadInsightBills(userId, now);
  return {
    priceWatch: buildPriceWatch(bills),
    recurring: detectRecurring(bills, now),
    gst: summarizeGst(bills, now),
    billCount: bills.length,
  };
}

export type Insights = Awaited<ReturnType<typeof loadInsights>>;
