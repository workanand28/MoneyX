import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isPushServiceEndpoint } from "@/lib/push";
import { limitWrites } from "@/lib/rate-limit";

const subscriptionSchema = z
  .object({
    endpoint: z
      .string()
      .max(2048)
      .refine(isPushServiceEndpoint, "Use a supported push service."),
    expirationTime: z.number().nullable().optional(),
    keys: z
      .object({
        p256dh: z.string().min(1).max(256),
        auth: z.string().min(1).max(256),
      })
      .strict(),
  })
  .strict();

async function getUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user.id ?? null;
}

export async function POST(request: Request) {
  const userId = await getUserId();
  if (!userId) {
    return NextResponse.json(
      {
        error: {
          code: "UNAUTHORIZED",
          message: "Sign in to enable reminders.",
        },
      },
      { status: 401 },
    );
  }
  const limited = await limitWrites(userId);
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
  const parsed = subscriptionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid push subscription.",
        },
      },
      { status: 422 },
    );
  }
  const { endpoint, keys } = parsed.data;
  await prisma.pushSubscription.upsert({
    where: { endpoint },
    update: { userId, p256dh: keys.p256dh, auth: keys.auth },
    create: { userId, endpoint, p256dh: keys.p256dh, auth: keys.auth },
  });
  return NextResponse.json({ data: { subscribed: true } }, { status: 201 });
}

export async function DELETE(request: Request) {
  const userId = await getUserId();
  if (!userId) {
    return NextResponse.json(
      {
        error: {
          code: "UNAUTHORIZED",
          message: "Sign in to manage reminders.",
        },
      },
      { status: 401 },
    );
  }
  const limited = await limitWrites(userId);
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
  const endpoint = z
    .string()
    .url()
    .safeParse(
      typeof body === "object" && body !== null && "endpoint" in body
        ? body.endpoint
        : null,
    );
  if (!endpoint.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid subscription endpoint.",
        },
      },
      { status: 422 },
    );
  }
  await prisma.pushSubscription.deleteMany({
    where: { endpoint: endpoint.data, userId },
  });
  return NextResponse.json({ data: { unsubscribed: true } });
}
