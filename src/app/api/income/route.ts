import { Prisma } from "@prisma/client";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { getFieldErrors } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { extraIncomeCreateSchema } from "@/lib/planner/schema";
import { limitWrites } from "@/lib/rate-limit";

export async function GET() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      {
        error: {
          code: "UNAUTHORIZED",
          message: "Sign in to view extra income.",
        },
      },
      { status: 401 },
    );
  }
  const entries = await prisma.extraIncome.findMany({
    where: { userId: session.user.id },
    orderBy: [{ receivedAt: "desc" }, { createdAt: "desc" }],
  });
  return NextResponse.json({
    data: entries.map((entry) => ({
      ...entry,
      amountPaise: entry.amountPaise.toString(),
      receivedAt: entry.receivedAt.toISOString().slice(0, 10),
    })),
  });
}

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Sign in to record income." } },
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
  const parsed = extraIncomeCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Enter valid income details.",
          fields: getFieldErrors(parsed.error),
        },
      },
      { status: 422 },
    );
  }

  const input = parsed.data;
  const data = {
    clientId: input.clientId,
    userId: session.user.id,
    description: input.description,
    amountPaise: BigInt(input.amountPaise),
    ...(input.receivedAt
      ? { receivedAt: new Date(`${input.receivedAt}T00:00:00.000Z`) }
      : {}),
  };
  try {
    const entry = await prisma.extraIncome.create({
      data,
      select: {
        id: true,
        clientId: true,
        description: true,
        amountPaise: true,
        receivedAt: true,
      },
    });
    return NextResponse.json(
      {
        data: {
          ...entry,
          amountPaise: entry.amountPaise.toString(),
          receivedAt: entry.receivedAt.toISOString().slice(0, 10),
        },
      },
      { status: 201 },
    );
  } catch (cause) {
    if (
      cause instanceof Prisma.PrismaClientKnownRequestError &&
      cause.code === "P2002"
    ) {
      const existing = await prisma.extraIncome.findUnique({
        where: {
          userId_clientId: {
            userId: session.user.id,
            clientId: input.clientId,
          },
        },
      });
      if (existing) {
        const sameRequest =
          existing.description === input.description &&
          existing.amountPaise === BigInt(input.amountPaise);
        return NextResponse.json(
          {
            error: {
              code: sameRequest ? "DUPLICATE_REQUEST" : "CLIENT_ID_CONFLICT",
              message: sameRequest
                ? "This income entry is already recorded."
                : "This client ID was used for different income details.",
            },
            ...(sameRequest
              ? {
                  data: {
                    ...existing,
                    amountPaise: existing.amountPaise.toString(),
                    receivedAt: existing.receivedAt.toISOString().slice(0, 10),
                  },
                }
              : {}),
          },
          { status: sameRequest ? 200 : 409 },
        );
      }
    }
    throw cause;
  }
}
