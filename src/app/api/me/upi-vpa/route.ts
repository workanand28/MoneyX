import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { validationError } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { upiVpaSchema } from "@/lib/groups/schema";
import { prisma } from "@/lib/prisma";
import { limitWrites } from "@/lib/rate-limit";

export async function PATCH(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      {
        error: {
          code: "UNAUTHORIZED",
          message: "Sign in to update your UPI ID.",
        },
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
  const parsed = z.object({ upiVpa: upiVpaSchema }).safeParse(body);
  if (!parsed.success) {
    return validationError(parsed.error, "Enter a valid UPI ID.");
  }
  const profile = await prisma.profile.upsert({
    where: { userId: session.user.id },
    update: { upiVpa: parsed.data.upiVpa },
    create: {
      userId: session.user.id,
      upiVpa: parsed.data.upiVpa,
      monthlyIncomePaise: 0n,
      cycleDay: 1,
    },
    select: { upiVpa: true },
  });
  return NextResponse.json({ data: profile });
}
