import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api-response";
import {
  getKolkataCycleInstantBounds,
  getKolkataDate,
  isDateInCycle,
} from "@/lib/cycle";
import { detectRecurring } from "@/lib/insights";
import { loadInsightBills } from "@/lib/insights-data";
import { prisma } from "@/lib/prisma";
import {
  buildReminders,
  deliverReminders,
  isPushConfigured,
  sendPush,
} from "@/lib/push";
import { deleteOldRateLimits } from "@/lib/rate-limit";
import { loadMonthEndSummary } from "@/lib/summary-data";

function isAuthorized(request: Request, secret: string) {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(
    digest(request.headers.get("authorization") ?? ""),
    digest(`Bearer ${secret}`),
  );
}

async function remindUser(userId: string, cycleDay: number, now: Date) {
  const summary = await loadMonthEndSummary(userId, { now });
  if (!summary) return { delivered: 0, removed: 0, failed: 0 };

  const goals = await prisma.goal.findMany({
    where: { userId, plannedMonthlyPaise: { gt: 0n } },
    select: {
      id: true,
      name: true,
      targetPaise: true,
      alreadySavedPaise: true,
      plannedMonthlyPaise: true,
      contributions: {
        where: {
          contributedAt: {
            gte: getKolkataCycleInstantBounds(summary.cycle, cycleDay).start,
          },
        },
        select: { amountPaise: true, contributedAt: true },
      },
    },
  });
  const reminders = buildReminders({
    now,
    cycleEnd: summary.cycle.end,
    spendPaise: summary.spendPaise,
    goals: goals.map((goal) => ({
      id: goal.id,
      name: goal.name,
      targetPaise: goal.targetPaise,
      savedPaise: goal.alreadySavedPaise,
      plannedMonthlyPaise: goal.plannedMonthlyPaise,
      contributedThisCyclePaise: goal.contributions
        .filter(({ contributedAt }) =>
          isDateInCycle(getKolkataDate(contributedAt), summary.cycle),
        )
        .reduce((total, { amountPaise }) => total + amountPaise, 0n),
    })),
    owedToYou: summary.owedToYou,
    upcomingCharges: detectRecurring(await loadInsightBills(userId, now), now)
      .upcoming,
  });
  return deliverReminders({
    subscriptions: await prisma.pushSubscription.findMany({
      where: { userId },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    }),
    reminders,
    send: sendPush,
    // deleteMany, because the user may unsubscribe while this runs.
    removeSubscription: (id) =>
      prisma.pushSubscription.deleteMany({ where: { id } }),
  });
}

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return errorResponse(
      503,
      "CRON_NOT_CONFIGURED",
      "CRON_SECRET is not configured.",
    );
  }
  if (!isAuthorized(request, secret)) {
    return errorResponse(401, "UNAUTHORIZED", "Invalid cron authorization.");
  }
  if (!isPushConfigured()) {
    return errorResponse(
      503,
      "PUSH_NOT_CONFIGURED",
      "VAPID keys are not configured.",
    );
  }

  const now = new Date();
  const users = await prisma.user.findMany({
    where: { pushSubscriptions: { some: {} }, profile: { isNot: null } },
    select: { id: true, profile: { select: { cycleDay: true } } },
  });
  const result = { users: users.length, delivered: 0, removed: 0, failed: 0 };
  for (const { id, profile } of users) {
    if (!profile) continue;
    try {
      const sent = await remindUser(id, profile.cycleDay, now);
      result.delivered += sent.delivered;
      result.removed += sent.removed;
      result.failed += sent.failed;
    } catch (cause) {
      // One user's bad data must not cost everyone else their reminder.
      console.error("Reminders failed for a user:", cause);
      result.failed += 1;
    }
  }
  await deleteOldRateLimits(now);
  return NextResponse.json({ data: result });
}
