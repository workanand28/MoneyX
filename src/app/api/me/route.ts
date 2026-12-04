import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, getFieldErrors } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { limitWrites } from "@/lib/rate-limit";

const profileSchema = z.object({
  monthlyIncomePaise: z
    .string()
    .regex(/^(0|[1-9]\d{0,18})$/)
    .refine((value) => BigInt(value) <= 9223372036854775807n),
  cycleDay: z.number().int().min(1).max(31),
});

export async function GET() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return errorResponse(401, "UNAUTHORIZED", "Sign in required");
  }
  const profile = await prisma.profile.findUnique({
    where: { userId: session.user.id },
    select: { monthlyIncomePaise: true, cycleDay: true, upiVpa: true },
  });
  return NextResponse.json({
    data: {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      // null until onboarding is complete
      profile: profile && {
        ...profile,
        monthlyIncomePaise: profile.monthlyIncomePaise.toString(),
      },
    },
  });
}

export async function PATCH(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Sign in required" } },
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
          message: "Request body must be valid JSON",
        },
      },
      { status: 400 },
    );
  }

  const parsed = profileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid profile",
          fields: getFieldErrors(parsed.error),
        },
      },
      { status: 422 },
    );
  }

  const profile = await prisma.profile.upsert({
    where: { userId: session.user.id },
    update: {
      monthlyIncomePaise: BigInt(parsed.data.monthlyIncomePaise),
      cycleDay: parsed.data.cycleDay,
    },
    create: {
      userId: session.user.id,
      monthlyIncomePaise: BigInt(parsed.data.monthlyIncomePaise),
      cycleDay: parsed.data.cycleDay,
    },
  });

  return NextResponse.json({
    data: {
      ...profile,
      monthlyIncomePaise: profile.monthlyIncomePaise.toString(),
    },
  });
}
