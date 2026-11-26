import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { errorResponse, validationError } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { isRateStale } from "@/lib/instruments";
import { loadPlannableGoals } from "@/lib/planner/load";
import { allocateGoals, recommendInstruments } from "@/lib/planner/portfolio";
import { instrumentsQuerySchema } from "@/lib/planner/schema";

export async function GET(
  request: Request,
  context: { params: Promise<{ goalId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return errorResponse(401, "UNAUTHORIZED", "Sign in to view suggestions.");
  }
  const parsed = instrumentsQuerySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!parsed.success) {
    return validationError(parsed.error, "Invalid savings limit.");
  }

  const now = new Date();
  const { goalId } = await context.params;
  const planning = await loadPlannableGoals(session.user.id, now);
  const goal = planning?.goals.find(({ id }) => id === goalId);
  if (!planning || !goal) {
    return errorResponse(404, "NOT_FOUND", "Goal not found.");
  }

  const portfolio = allocateGoals({
    monthlyIncomePaise: planning.monthlyIncomePaise,
    maxSaveRatio: parsed.data.maxSaveRatio,
    goals: planning.goals,
    now,
  });
  const instruments = recommendInstruments(goal, portfolio, now).map(
    (instrument) => ({
      ...instrument,
      investedPaise: instrument.investedPaise.toString(),
      expectedInterestPaise:
        instrument.expectedInterestPaise?.toString() ?? null,
      rateMayBeOutdated: isRateStale(instrument.asOf, now),
    }),
  );
  return NextResponse.json({
    data: {
      goalId,
      eligible: instruments.filter(({ eligible }) => eligible),
      ineligible: instruments.filter(({ eligible }) => !eligible),
      disclaimer: "Education only, not investment advice.",
    },
  });
}
