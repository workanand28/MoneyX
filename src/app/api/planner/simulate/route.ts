import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { getFieldErrors } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { calculateSavingsPlan } from "@/lib/planner";
import { plannerSimulationSchema } from "@/lib/planner/schema";
import { limitWrites } from "@/lib/rate-limit";

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Sign in to plan a goal." } },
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
  const parsed = plannerSimulationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Invalid planning details.",
          fields: getFieldErrors(parsed.error),
        },
      },
      { status: 422 },
    );
  }
  const profile = await prisma.profile.findUnique({
    where: { userId: session.user.id },
    select: { monthlyIncomePaise: true },
  });
  if (!profile) {
    return NextResponse.json(
      {
        error: {
          code: "PROFILE_REQUIRED",
          message: "Complete onboarding first.",
        },
      },
      { status: 422 },
    );
  }

  const input = parsed.data;
  const plan = calculateSavingsPlan({
    name: input.name,
    targetPaise: BigInt(input.targetPaise),
    alreadySavedPaise: BigInt(input.alreadySavedPaise),
    monthlyIncomePaise: profile.monthlyIncomePaise,
    months: input.months,
    maxSaveRatio: input.maxSaveRatio,
    annualInterestRateBps: input.annualInterestRateBps,
  });
  return NextResponse.json({
    data: {
      ...plan,
      goal: { ...plan.goal, targetPaise: plan.goal.targetPaise.toString() },
      monthlyIncomePaise: plan.monthlyIncomePaise.toString(),
      requiredMonthlyPaise: plan.requiredMonthlyPaise.toString(),
      shortfallMonthlyPaise: plan.shortfallMonthlyPaise.toString(),
      annualInterestRateBps: input.annualInterestRateBps,
      options: plan.options.map((option) => ({
        ...option,
        fromPocketPaise: option.fromPocketPaise.toString(),
        extraEarnPaise: option.extraEarnPaise.toString(),
      })),
    },
  });
}
