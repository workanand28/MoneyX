import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { limitWrites } from "@/lib/rate-limit";

/**
 * Cancels a pending payment. The recipient may decline it at any time; the
 * sender may withdraw it until the recipient has confirmed receiving the money.
 */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ groupId: string; settlementId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return errorResponse(401, "UNAUTHORIZED", "Sign in to cancel a payment.");
  }
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;
  const { groupId, settlementId } = await context.params;
  const userId = session.user.id;

  // The conditions live in the update so a concurrent confirmation wins cleanly.
  const cancelled = await prisma.settlement.updateMany({
    where: {
      id: settlementId,
      groupId,
      status: "pending",
      OR: [{ toUserId: userId }, { userId, recipientConfirmedAt: null }],
    },
    data: { status: "cancelled" },
  });
  if (cancelled.count > 0) {
    return NextResponse.json({ data: { cancelled: true } });
  }

  const settlement = await prisma.settlement.findFirst({
    where: {
      id: settlementId,
      groupId,
      OR: [{ userId }, { toUserId: userId }],
    },
    select: { status: true },
  });
  if (!settlement) {
    return errorResponse(
      403,
      "FORBIDDEN",
      "Only the sender or recipient can cancel this payment.",
    );
  }
  return errorResponse(
    409,
    "SETTLEMENT_NOT_CANCELLABLE",
    settlement.status === "pending"
      ? "The recipient has already confirmed this payment."
      : "This payment is no longer pending.",
  );
}
