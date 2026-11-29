import {
  calculateGroupBalances,
  collectBalanceMemberIds,
} from "@/lib/balances";
import { getKolkataCycleInstantBounds, getKolkataDate } from "@/lib/cycle";
import { prisma } from "@/lib/prisma";
import {
  buildMonthEndSummary,
  collectPersonalDebts,
  resolveSummaryCycle,
} from "@/lib/summary";
import { buildWrapped } from "@/lib/wrapped";

async function loadDebts(userId: string) {
  const memberships = await prisma.groupMember.findMany({
    where: { userId },
    select: {
      group: {
        select: {
          members: {
            select: { userId: true, user: { select: { name: true } } },
          },
          billSplits: {
            select: {
              payerId: true,
              bill: { select: { totalPaise: true } },
              shares: { select: { userId: true, sharePaise: true } },
            },
          },
          settlements: {
            where: { status: "settled" },
            select: { userId: true, toUserId: true, amountPaise: true },
          },
        },
      },
    },
  });
  return collectPersonalDebts(
    userId,
    memberships.map(({ group }) => {
      const splits = group.billSplits.map((split) => ({
        payerId: split.payerId,
        totalPaise: split.bill.totalPaise,
        shares: split.shares,
      }));
      const settlements = group.settlements.map((settlement) => ({
        fromUserId: settlement.userId,
        toUserId: settlement.toUserId,
        amountPaise: settlement.amountPaise,
      }));
      const memberIds = collectBalanceMemberIds({
        members: group.members.map(({ userId: id }) => ({ id })),
        splits,
        settlements,
      });
      return {
        names: new Map(
          group.members.map(({ userId: id, user }) => [id, user.name]),
        ),
        transfers: calculateGroupBalances(memberIds, splits, settlements)
          .transfers,
      };
    }),
  );
}

/** Everything a cycle's summary is built from, or null before onboarding. */
async function loadSummaryInputs(
  userId: string,
  options: { now?: Date; cycleKey?: string } = {},
) {
  const { now = new Date(), cycleKey } = options;
  const profile = await prisma.profile.findUnique({
    where: { userId },
    select: { cycleDay: true, monthlyIncomePaise: true },
  });
  if (!profile) return null;

  const { cycle, previousCycle } = resolveSummaryCycle(
    profile.cycleDay,
    now,
    cycleKey,
  );
  // Rows hold either a UTC-midnight date or an instant. This range covers both;
  // buildMonthEndSummary then decides by the date in India.
  const cycleInstants = {
    gte: getKolkataCycleInstantBounds(cycle, profile.cycleDay).start,
    lt: cycle.end,
  };
  const [shares, extraIncome, goals, debts] = await Promise.all([
    prisma.share.findMany({
      where: {
        userId,
        bill: { billDate: { gte: previousCycle.start, lt: cycle.end } },
      },
      orderBy: { bill: { billDate: "desc" } },
      select: {
        sharePaise: true,
        bill: {
          select: {
            id: true,
            merchant: true,
            billDate: true,
            items: {
              select: {
                amountPaise: true,
                category: { select: { name: true } },
              },
            },
          },
        },
      },
    }),
    prisma.extraIncome.findMany({
      where: { userId, receivedAt: cycleInstants },
      select: { amountPaise: true, receivedAt: true },
    }),
    prisma.goal.findMany({
      where: { userId },
      select: {
        id: true,
        name: true,
        targetPaise: true,
        alreadySavedPaise: true,
        priority: true,
        targetDate: true,
        plannedPocketPaise: true,
        contributions: {
          where: { userId, contributedAt: cycleInstants },
          select: { amountPaise: true, contributedAt: true },
        },
      },
    }),
    loadDebts(userId),
  ]);

  return {
    cycleDay: profile.cycleDay,
    now,
    ...(cycleKey ? { cycleKey } : {}),
    bills: shares.map(({ sharePaise, bill }) => ({
      id: bill.id,
      merchant: bill.merchant,
      billDate: bill.billDate.toISOString().slice(0, 10),
      sharePaise,
      items: bill.items.map(({ amountPaise, category }) => ({
        amountPaise,
        categoryName: category?.name ?? null,
      })),
    })),
    monthlyIncomePaise: profile.monthlyIncomePaise,
    extraIncome,
    goals: goals.map(({ alreadySavedPaise, ...goal }) => ({
      ...goal,
      savedPaise: alreadySavedPaise,
    })),
    ...debts,
  };
}

/** The summary of a cycle ("2026-11"), or null before onboarding. */
export async function loadMonthEndSummary(
  userId: string,
  options: { now?: Date; cycleKey?: string } = {},
) {
  const inputs = await loadSummaryInputs(userId, options);
  return inputs ? buildMonthEndSummary(inputs) : null;
}

/** MoneyX Wrapped for a cycle, or null before onboarding. */
export async function loadWrapped(
  userId: string,
  options: { now?: Date; cycleKey?: string } = {},
) {
  const inputs = await loadSummaryInputs(userId, options);
  if (!inputs) return null;
  const summary = buildMonthEndSummary(inputs);
  return buildWrapped({
    summary,
    bills: inputs.bills,
    today: getKolkataDate(inputs.now),
  });
}
