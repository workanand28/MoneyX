import { Prisma } from "@prisma/client";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { getFieldErrors } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  addContribution,
  overTargetMessage,
} from "@/lib/planner/contributions";
import { contributionSchema } from "@/lib/planner/schema";
import { limitWrites } from "@/lib/rate-limit";

export async function POST(
  request: Request,
  context: { params: Promise<{ goalId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      {
        error: { code: "UNAUTHORIZED", message: "Sign in to record savings." },
      },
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
  const parsed = contributionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Enter a valid contribution.",
          fields: getFieldErrors(parsed.error),
        },
      },
      { status: 422 },
    );
  }

  const { goalId } = await context.params;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const goal = await transaction.goal.findFirst({
        where: { id: goalId, userId: session.user.id },
        select: { id: true },
      });
      if (!goal) return { error: "NOT_FOUND" as const };

      const existing = await transaction.contribution.findUnique({
        where: {
          userId_clientId: {
            userId: session.user.id,
            clientId: parsed.data.clientId,
          },
        },
        select: { id: true, goalId: true, amountPaise: true },
      });
      const amountPaise = BigInt(parsed.data.amountPaise);
      if (existing) {
        if (
          existing.goalId !== goalId ||
          existing.amountPaise !== amountPaise
        ) {
          return { error: "CLIENT_ID_CONFLICT" as const };
        }
        const current = await transaction.goal.findUniqueOrThrow({
          where: { id: goalId },
          select: { alreadySavedPaise: true },
        });
        return {
          id: existing.id,
          alreadySavedPaise: current.alreadySavedPaise,
          replay: true,
        };
      }

      const outcome = await addContribution(transaction, {
        userId: session.user.id,
        goalId,
        clientId: parsed.data.clientId,
        amountPaise,
      });
      if (outcome.status === "not_found")
        return { error: "NOT_FOUND" as const };
      if (outcome.status === "over_target") {
        return {
          error: "OVER_TARGET" as const,
          message: overTargetMessage(outcome.name, outcome.remainingPaise),
        };
      }
      return {
        id: outcome.id,
        alreadySavedPaise: outcome.alreadySavedPaise,
        replay: false,
      };
    });

    if ("error" in result && result.error === "OVER_TARGET") {
      return NextResponse.json(
        { error: { code: "OVER_TARGET", message: result.message } },
        { status: 422 },
      );
    }
    if ("error" in result) {
      const conflict = result.error === "CLIENT_ID_CONFLICT";
      return NextResponse.json(
        {
          error: {
            code: result.error,
            message: conflict
              ? "This contribution request was already used."
              : "Goal not found.",
          },
        },
        { status: conflict ? 409 : 404 },
      );
    }
    return NextResponse.json(
      {
        data: {
          id: result.id,
          alreadySavedPaise: result.alreadySavedPaise.toString(),
        },
      },
      { status: result.replay ? 200 : 201 },
    );
  } catch (cause) {
    if (
      cause instanceof Prisma.PrismaClientKnownRequestError &&
      cause.code === "P2002"
    ) {
      return NextResponse.json(
        {
          error: {
            code: "CONTRIBUTION_CONFLICT",
            message:
              "This contribution was recorded concurrently. Refresh the goal.",
          },
        },
        { status: 409 },
      );
    }
    throw cause;
  }
}
