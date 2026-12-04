import { headers } from "next/headers";
import type { NextResponse } from "next/server";
import { errorResponse, validationError } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { limitReports } from "@/lib/rate-limit";
import type { MonthEndSummary } from "@/lib/summary";
import { loadMonthEndSummary } from "@/lib/summary-data";
import { summaryQuerySchema } from "@/lib/summary-query";

/** The signed-in user's summary for a request's `cycle`, or the error to send. */
export async function readSummaryRequest(
  request: Request,
): Promise<{ summary: MonthEndSummary } | { error: NextResponse }> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return {
      error: errorResponse(
        401,
        "UNAUTHORIZED",
        "Sign in to view your summary.",
      ),
    };
  }
  const limited = await limitReports(session.user.id);
  if (limited) return { error: limited };
  const query = summaryQuerySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!query.success) {
    return {
      error: validationError(query.error, "Choose a cycle such as 2026-11."),
    };
  }
  const summary = await loadMonthEndSummary(session.user.id, {
    ...(query.data.cycle ? { cycleKey: query.data.cycle } : {}),
  });
  if (!summary) {
    return {
      error: errorResponse(
        409,
        "ONBOARDING_REQUIRED",
        "Add your income and cycle day first.",
      ),
    };
  }
  return { summary };
}
