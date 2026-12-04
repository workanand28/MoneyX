import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { limitWrites } from "@/lib/rate-limit";

export async function POST(
  _request: Request,
  context: {
    params: Promise<{ groupId: string; settlementId: string }>;
  },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      {
        error: { code: "UNAUTHORIZED", message: "Sign in to confirm payment." },
      },
      { status: 401 },
    );
  }
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;
  const { groupId, settlementId } = await context.params;
  const result = await prisma.$transaction(async (transaction) => {
    const settlement = await transaction.settlement.findFirst({
      where: {
        id: settlementId,
        groupId,
        status: "pending",
        group: { members: { some: { userId: session.user.id } } },
      },
      select: {
        id: true,
        userId: true,
        toUserId: true,
        senderConfirmedAt: true,
        recipientConfirmedAt: true,
      },
    });
    if (!settlement) return "NOT_FOUND" as const;

    const isSender = settlement.userId === session.user.id;
    const isRecipient = settlement.toUserId === session.user.id;
    if (!isSender && !isRecipient) return "FORBIDDEN" as const;

    const now = new Date();
    if (isSender && !settlement.senderConfirmedAt) {
      await transaction.settlement.updateMany({
        where: { id: settlement.id, senderConfirmedAt: null },
        data: { senderConfirmedAt: now },
      });
    }
    if (isRecipient && !settlement.recipientConfirmedAt) {
      await transaction.settlement.updateMany({
        where: { id: settlement.id, recipientConfirmedAt: null },
        data: { recipientConfirmedAt: now },
      });
    }
    await transaction.settlement.updateMany({
      where: {
        id: settlement.id,
        status: "pending",
        senderConfirmedAt: { not: null },
        recipientConfirmedAt: { not: null },
      },
      data: { status: "settled" },
    });
    const updated = await transaction.settlement.findUniqueOrThrow({
      where: { id: settlement.id },
      select: {
        status: true,
        senderConfirmedAt: true,
        recipientConfirmedAt: true,
      },
    });
    return {
      status: updated.status,
      senderConfirmed: updated.senderConfirmedAt !== null,
      recipientConfirmed: updated.recipientConfirmedAt !== null,
    };
  });

  if (result === "NOT_FOUND") {
    return NextResponse.json(
      {
        error: { code: "NOT_FOUND", message: "Pending settlement not found." },
      },
      { status: 404 },
    );
  }
  if (result === "FORBIDDEN") {
    return NextResponse.json(
      {
        error: {
          code: "FORBIDDEN",
          message: "Only the sender or recipient can confirm this payment.",
        },
      },
      { status: 403 },
    );
  }
  return NextResponse.json({ data: result });
}
