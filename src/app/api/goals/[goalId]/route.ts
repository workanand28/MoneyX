import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { getFieldErrors } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  addCalendarMonths,
  calculateSavingsPlan,
  getGoalMonthsRemaining,
} from "@/lib/planner";
import { trackGoal } from "@/lib/planner/portfolio";
import { serializeTracking } from "@/lib/planner/serialize";
import { goalUpdateSchema } from "@/lib/planner/schema";
import { limitWrites } from "@/lib/rate-limit";

type RouteContext = { params: Promise<{ goalId: string }> };

function errorResponse(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function GET(_request: Request, context: RouteContext) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session)
    return errorResponse(401, "UNAUTHORIZED", "Sign in to view a goal.");

  const { goalId } = await context.params;
  const [found, profile] = await Promise.all([
    prisma.goal.findFirst({
      where: { id: goalId, userId: session.user.id },
      include: {
        contributions: { select: { amountPaise: true, contributedAt: true } },
      },
    }),
    prisma.profile.findUnique({
      where: { userId: session.user.id },
      select: { cycleDay: true },
    }),
  ]);
  if (!found) return errorResponse(404, "NOT_FOUND", "Goal not found.");

  const { contributions, ...goal } = found;
  return NextResponse.json({
    data: {
      ...goalResponse(goal),
      ...serializeTracking(
        trackGoal(
          { ...goal, contributions },
          profile?.cycleDay ?? 1,
          new Date(),
        ),
      ),
    },
  });
}

export async function PATCH(request: Request, context: RouteContext) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session)
    return errorResponse(401, "UNAUTHORIZED", "Sign in to update a goal.");
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse(
      400,
      "INVALID_JSON",
      "Request body must be valid JSON.",
    );
  }
  const parsed = goalUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid goal update.",
          fields: getFieldErrors(parsed.error),
        },
      },
      { status: 422 },
    );
  }

  const { goalId } = await context.params;
  const existing = await prisma.goal.findFirst({
    where: { id: goalId, userId: session.user.id },
  });
  if (!existing) return errorResponse(404, "NOT_FOUND", "Goal not found.");

  const input = parsed.data;
  const targetDate =
    input.targetDate !== undefined
      ? new Date(`${input.targetDate}T00:00:00.000Z`)
      : input.targetMonths !== undefined
        ? addCalendarMonths(new Date(), input.targetMonths)
        : existing.targetDate;
  const targetMonths =
    input.targetMonths ??
    (targetDate ? getGoalMonthsRemaining(targetDate) : existing.targetMonths);
  // The edit form sends every field, so compare values: a rename must not
  // discard the plan the user picked.
  const scheduleChanged =
    input.targetMonths !== undefined ||
    (input.targetDate !== undefined &&
      targetDate?.getTime() !== existing.targetDate?.getTime());
  const planInputsChanged =
    scheduleChanged ||
    (input.targetPaise !== undefined &&
      BigInt(input.targetPaise) !== existing.targetPaise) ||
    (input.alreadySavedPaise !== undefined &&
      BigInt(input.alreadySavedPaise) !== existing.alreadySavedPaise);

  const data = {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.targetPaise !== undefined
      ? { targetPaise: BigInt(input.targetPaise) }
      : {}),
    ...(input.alreadySavedPaise !== undefined
      ? { alreadySavedPaise: BigInt(input.alreadySavedPaise) }
      : {}),
    ...(input.priority !== undefined ? { priority: input.priority } : {}),
    ...(scheduleChanged ? { targetDate, targetMonths } : {}),
  };

  if (input.selectedOptionId !== undefined) {
    if (input.selectedOptionId === null) {
      Object.assign(data, {
        selectedOptionId: null,
        plannedMonthlyPaise: null,
        plannedPocketPaise: null,
        plannedExtraPaise: null,
        plannedMonths: null,
        plannedStartedAt: null,
      });
    } else {
      const profile = await prisma.profile.findUnique({
        where: { userId: session.user.id },
        select: { monthlyIncomePaise: true },
      });
      if (!profile) {
        return errorResponse(
          422,
          "PROFILE_REQUIRED",
          "Complete onboarding first.",
        );
      }
      const plan = calculateSavingsPlan({
        name: input.name ?? existing.name,
        targetPaise:
          input.targetPaise === undefined
            ? existing.targetPaise
            : BigInt(input.targetPaise),
        alreadySavedPaise:
          input.alreadySavedPaise === undefined
            ? existing.alreadySavedPaise
            : BigInt(input.alreadySavedPaise),
        monthlyIncomePaise: profile.monthlyIncomePaise,
        months: targetMonths ?? 1,
        ...(input.maxSaveRatio !== undefined
          ? { maxSaveRatio: input.maxSaveRatio }
          : {}),
        ...(input.annualInterestRateBps !== undefined
          ? { annualInterestRateBps: input.annualInterestRateBps }
          : {}),
      });
      const option = plan.options.find(
        ({ id }) => id === input.selectedOptionId,
      );
      if (!option) {
        return errorResponse(
          422,
          "INVALID_OPTION",
          "This savings option is unavailable.",
        );
      }
      Object.assign(data, {
        selectedOptionId: option.id,
        plannedMonthlyPaise: option.fromPocketPaise + option.extraEarnPaise,
        plannedPocketPaise: option.fromPocketPaise,
        plannedExtraPaise: option.extraEarnPaise,
        plannedMonths: option.months,
        plannedStartedAt: new Date(),
      });
    }
  } else if (planInputsChanged) {
    Object.assign(data, {
      selectedOptionId: null,
      plannedMonthlyPaise: null,
      plannedPocketPaise: null,
      plannedExtraPaise: null,
      plannedMonths: null,
      plannedStartedAt: null,
    });
  }

  const goal = await prisma.goal.update({ where: { id: existing.id }, data });
  return NextResponse.json({ data: goalResponse(goal) });
}

export async function DELETE(_request: Request, context: RouteContext) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session)
    return errorResponse(401, "UNAUTHORIZED", "Sign in to delete a goal.");
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;

  const { goalId } = await context.params;
  const deleted = await prisma.goal.deleteMany({
    where: { id: goalId, userId: session.user.id },
  });
  if (deleted.count === 0)
    return errorResponse(404, "NOT_FOUND", "Goal not found.");
  return NextResponse.json({ data: { deleted: true } });
}

function goalResponse(goal: {
  id: string;
  name: string;
  targetPaise: bigint;
  targetDate: Date | null;
  targetMonths: number | null;
  priority: number;
  alreadySavedPaise: bigint;
  selectedOptionId: string | null;
  plannedMonthlyPaise: bigint | null;
  plannedPocketPaise: bigint | null;
  plannedExtraPaise: bigint | null;
  plannedMonths: number | null;
  plannedStartedAt: Date | null;
}) {
  return {
    ...goal,
    targetPaise: goal.targetPaise.toString(),
    targetDate: goal.targetDate?.toISOString().slice(0, 10) ?? null,
    alreadySavedPaise: goal.alreadySavedPaise.toString(),
    plannedMonthlyPaise: goal.plannedMonthlyPaise?.toString() ?? null,
    plannedPocketPaise: goal.plannedPocketPaise?.toString() ?? null,
    plannedExtraPaise: goal.plannedExtraPaise?.toString() ?? null,
  };
}
