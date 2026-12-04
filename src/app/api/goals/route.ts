import { Prisma } from "@prisma/client";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { getFieldErrors } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { addCalendarMonths, getGoalMonthsRemaining } from "@/lib/planner";
import { trackGoal } from "@/lib/planner/portfolio";
import { serializeTracking } from "@/lib/planner/serialize";
import { goalCreateSchema } from "@/lib/planner/schema";
import { limitWrites } from "@/lib/rate-limit";

function serializeGoal(goal: {
  id: string;
  clientId: string;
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
  createdAt: Date;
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

export async function GET() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      {
        error: { code: "UNAUTHORIZED", message: "Sign in to view your goals." },
      },
      { status: 401 },
    );
  }

  const [goals, profile] = await Promise.all([
    prisma.goal.findMany({
      where: { userId: session.user.id },
      orderBy: [
        { priority: "asc" },
        { targetDate: "asc" },
        { createdAt: "asc" },
      ],
      include: {
        contributions: { select: { amountPaise: true, contributedAt: true } },
      },
    }),
    prisma.profile.findUnique({
      where: { userId: session.user.id },
      select: { monthlyIncomePaise: true, cycleDay: true },
    }),
  ]);
  const now = new Date();
  return NextResponse.json({
    data: {
      goals: goals.map(({ contributions, ...goal }) => ({
        ...serializeGoal(goal),
        ...serializeTracking(
          trackGoal({ ...goal, contributions }, profile?.cycleDay ?? 1, now),
        ),
      })),
      profile: profile
        ? {
            monthlyIncomePaise: profile.monthlyIncomePaise.toString(),
            cycleDay: profile.cycleDay,
          }
        : null,
    },
  });
}

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Sign in to create a goal." } },
      { status: 401 },
    );
  }
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
      },
      { status: 400 },
    );
  }
  const parsed = goalCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid goal details.",
          fields: getFieldErrors(parsed.error),
        },
      },
      { status: 422 },
    );
  }

  const input = parsed.data;
  const existing = await prisma.goal.findUnique({
    where: {
      userId_clientId: { userId: session.user.id, clientId: input.clientId },
    },
  });
  if (existing) {
    return NextResponse.json(
      { data: serializeGoal(existing) },
      { status: 200 },
    );
  }

  const targetDate = input.targetDate
    ? new Date(`${input.targetDate}T00:00:00.000Z`)
    : addCalendarMonths(new Date(), input.targetMonths!);
  const targetMonths = input.targetMonths ?? getGoalMonthsRemaining(targetDate);
  try {
    const goal = await prisma.goal.create({
      data: {
        clientId: input.clientId,
        userId: session.user.id,
        name: input.name,
        targetPaise: BigInt(input.targetPaise),
        targetDate,
        targetMonths,
        priority: input.priority,
        alreadySavedPaise: BigInt(input.alreadySavedPaise),
      },
    });
    return NextResponse.json({ data: serializeGoal(goal) }, { status: 201 });
  } catch (cause) {
    if (
      cause instanceof Prisma.PrismaClientKnownRequestError &&
      cause.code === "P2002"
    ) {
      const duplicate = await prisma.goal.findUnique({
        where: {
          userId_clientId: {
            userId: session.user.id,
            clientId: input.clientId,
          },
        },
      });
      if (duplicate) {
        return NextResponse.json(
          { data: serializeGoal(duplicate) },
          { status: 200 },
        );
      }
    }
    throw cause;
  }
}
