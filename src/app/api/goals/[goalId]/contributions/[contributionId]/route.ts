import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { removeContribution } from "@/lib/planner/contributions";
import { prisma } from "@/lib/prisma";
import { limitWrites } from "@/lib/rate-limit";

/** Takes back savings that were logged by mistake. */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ goalId: string; contributionId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return errorResponse(
      401,
      "UNAUTHORIZED",
      "Sign in to change your savings.",
    );
  }
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;

  const { goalId, contributionId } = await context.params;
  const result = await prisma.$transaction((transaction) =>
    removeContribution(transaction, {
      userId: session.user.id,
      goalId,
      contributionId,
    }),
  );
  if (!result) {
    return errorResponse(404, "NOT_FOUND", "These savings were not found.");
  }
  return NextResponse.json({
    data: { alreadySavedPaise: result.alreadySavedPaise.toString() },
  });
}
