import { headers } from "next/headers";
import { NextResponse } from "next/server";
import {
  errorResponse,
  invalidJsonError,
  readJsonBody,
  validationError,
} from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { loadPlannableGoals } from "@/lib/planner/load";
import { allocateGoals, calculateGoalDelays } from "@/lib/planner/portfolio";
import { affordCheckSchema } from "@/lib/planner/schema";
import { limitWrites } from "@/lib/rate-limit";

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return errorResponse(401, "UNAUTHORIZED", "Sign in to check a purchase.");
  }
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;

  const body = await readJsonBody(request);
  if (body === undefined) return invalidJsonError();
  const parsed = affordCheckSchema.safeParse(body);
  if (!parsed.success) {
    return validationError(parsed.error, "Enter a valid price.");
  }

  const now = new Date();
  const planning = await loadPlannableGoals(session.user.id, now);
  if (!planning) {
    return errorResponse(422, "PROFILE_REQUIRED", "Complete onboarding first.");
  }

  const { goals, monthlyIncomePaise, names } = planning;
  const portfolio = allocateGoals({
    monthlyIncomePaise,
    maxSaveRatio: parsed.data.maxSaveRatio,
    goals,
    now,
  });
  return NextResponse.json({
    data: {
      pricePaise: parsed.data.pricePaise,
      goals: calculateGoalDelays(
        BigInt(parsed.data.pricePaise),
        goals,
        portfolio,
      ).map(({ goalId, funded, delayDays }) => ({
        goalId,
        name: names.get(goalId),
        funded,
        delayDays: delayDays?.toString() ?? null,
      })),
    },
  });
}
