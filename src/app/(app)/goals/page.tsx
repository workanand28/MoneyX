import { GoalsDashboard } from "@/components/goals-dashboard";
import { auth } from "@/lib/auth";
import { SIGN_IN_PATH } from "@/lib/auth-paths";
import { trackGoal } from "@/lib/planner/portfolio";
import { aggregateCategorySpending } from "@/lib/planner/spending";
import { findHabits } from "@/lib/planner/tips";
import { prisma } from "@/lib/prisma";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";

export default async function GoalsPage() {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect(SIGN_IN_PATH);

  const now = new Date();
  const spendingSince = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const [profile, goals, incomes, shares] = await Promise.all([
    prisma.profile.findUnique({
      where: { userId: session.user.id },
      select: { monthlyIncomePaise: true, cycleDay: true },
    }),
    prisma.goal.findMany({
      where: { userId: session.user.id },
      orderBy: [
        { priority: "asc" },
        { targetDate: "asc" },
        { createdAt: "asc" },
      ],
      include: {
        contributions: {
          select: { id: true, amountPaise: true, contributedAt: true },
          orderBy: { contributedAt: "asc" },
        },
      },
    }),
    prisma.extraIncome.findMany({
      where: { userId: session.user.id },
      orderBy: [{ receivedAt: "desc" }, { createdAt: "desc" }],
      take: 100,
      select: {
        id: true,
        description: true,
        amountPaise: true,
        receivedAt: true,
      },
    }),
    prisma.share.findMany({
      where: {
        userId: session.user.id,
        bill: { billDate: { gte: spendingSince, lt: now } },
      },
      select: {
        sharePaise: true,
        split: { select: { group: { select: { type: true } } } },
        bill: {
          select: {
            items: {
              select: {
                name: true,
                amountPaise: true,
                category: { select: { name: true } },
              },
            },
          },
        },
      },
    }),
  ]);
  if (!profile) redirect("/onboarding");
  const categorySpending = aggregateCategorySpending(
    shares.map(({ sharePaise, bill }) => ({
      sharePaise,
      items: bill.items.map(({ amountPaise, category }) => ({
        amountPaise,
        categoryName: category?.name ?? null,
      })),
    })),
  );

  const habits = findHabits(
    shares.map(({ sharePaise, split, bill }) => ({
      sharePaise,
      household: split?.group.type === "flat",
      items: bill.items.map(({ name, amountPaise, category }) => ({
        name,
        amountPaise,
        categoryName: category?.name ?? null,
      })),
    })),
  ).slice(0, 10);

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      <h1 className="enter text-3xl font-bold sm:text-4xl">
        Goals and savings planner
      </h1>
      <GoalsDashboard
        initialGoals={goals.map((goal) => {
          const tracking = trackGoal(goal, profile.cycleDay, now);
          return {
            id: goal.id,
            name: goal.name,
            targetPaise: goal.targetPaise.toString(),
            targetDate: goal.targetDate?.toISOString().slice(0, 10) ?? null,
            targetMonths: goal.targetMonths,
            priority: goal.priority,
            alreadySavedPaise: goal.alreadySavedPaise.toString(),
            selectedOptionId: goal.selectedOptionId,
            plannedMonthlyPaise: goal.plannedMonthlyPaise?.toString() ?? null,
            plannedPocketPaise: goal.plannedPocketPaise?.toString() ?? null,
            plannedExtraPaise: goal.plannedExtraPaise?.toString() ?? null,
            plannedMonths: goal.plannedMonths,
            monthlyStatus: tracking.status,
            behindByPaise: tracking.behindByPaise.toString(),
            completedCycles: tracking.completedCycles,
            // Newest first, so a mistake just logged is at the top.
            recentSavings: goal.contributions
              .slice(-5)
              .reverse()
              .map(({ id, amountPaise, contributedAt }) => ({
                id,
                amountPaise: amountPaise.toString(),
                contributedAt: contributedAt.toISOString(),
              })),
          };
        })}
        initialIncomes={incomes.map((income) => ({
          id: income.id,
          description: income.description,
          amountPaise: income.amountPaise.toString(),
          receivedAt: income.receivedAt.toISOString().slice(0, 10),
        }))}
        categorySpending={categorySpending.map(
          ({ categoryName, amountPaise }) => ({
            categoryName,
            amountPaise: amountPaise.toString(),
          }),
        )}
        habits={habits.map(({ name, times, totalPaise }) => ({
          name,
          times,
          totalPaise: totalPaise.toString(),
        }))}
        monthlyIncomePaise={profile.monthlyIncomePaise.toString()}
        cycleDay={profile.cycleDay}
        userId={session.user.id}
      />
    </main>
  );
}
