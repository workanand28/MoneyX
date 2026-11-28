import { getCompletedSavingsCycles } from "@/lib/planner";
import type { PlannableGoal } from "@/lib/planner/portfolio";
import { prisma } from "@/lib/prisma";

/** The user's income and goals for planning, or null before onboarding. */
export async function loadPlannableGoals(userId: string, now: Date) {
  const [profile, goals] = await Promise.all([
    prisma.profile.findUnique({
      where: { userId },
      select: { monthlyIncomePaise: true, cycleDay: true },
    }),
    prisma.goal.findMany({
      where: { userId },
      orderBy: [
        { priority: "asc" },
        { targetDate: "asc" },
        { createdAt: "asc" },
      ],
    }),
  ]);
  if (!profile) return null;

  return {
    monthlyIncomePaise: profile.monthlyIncomePaise,
    names: new Map(goals.map(({ id, name }) => [id, name])),
    goals: goals.map((goal): PlannableGoal => ({
      id: goal.id,
      priority: goal.priority,
      targetPaise: goal.targetPaise,
      alreadySavedPaise: goal.alreadySavedPaise,
      targetDate: goal.targetDate,
      targetMonths: goal.targetMonths,
      plannedMonthlyPaise: goal.plannedMonthlyPaise,
      plannedMonths: goal.plannedMonths,
      completedCycles: getCompletedSavingsCycles(
        goal.plannedStartedAt ?? goal.createdAt,
        profile.cycleDay,
        now,
      ),
    })),
  };
}
