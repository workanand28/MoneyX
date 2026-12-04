import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import {
  calculateGroupBalances,
  collectBalanceMemberIds,
} from "@/lib/balances";
import { prisma } from "@/lib/prisma";
import { limitWrites } from "@/lib/rate-limit";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Sign in to leave a group." } },
      { status: 401 },
    );
  }
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;
  const { groupId } = await context.params;
  const group = await prisma.group.findFirst({
    where: {
      id: groupId,
      members: { some: { userId: session.user.id } },
    },
    select: {
      members: { select: { userId: true } },
      billSplits: {
        select: {
          payerId: true,
          bill: { select: { totalPaise: true } },
          shares: { select: { userId: true, sharePaise: true } },
        },
      },
      settlements: {
        where: { status: { in: ["pending", "settled"] } },
        select: {
          userId: true,
          toUserId: true,
          amountPaise: true,
          status: true,
        },
      },
    },
  });
  if (!group) {
    return NextResponse.json(
      {
        error: {
          code: "NOT_FOUND",
          message: "You are not a member of this group.",
        },
      },
      { status: 404 },
    );
  }
  const splits = group.billSplits.map((split) => ({
    payerId: split.payerId,
    totalPaise: split.bill.totalPaise,
    shares: split.shares,
  }));
  const settlements = group.settlements
    .filter((settlement) => settlement.status === "settled")
    .map((settlement) => ({
      fromUserId: settlement.userId,
      toUserId: settlement.toUserId,
      amountPaise: settlement.amountPaise,
    }));
  const memberIds = collectBalanceMemberIds({
    members: group.members.map(({ userId }) => ({ id: userId })),
    splits,
    settlements,
  });
  const balances = calculateGroupBalances(memberIds, splits, settlements);
  const pendingSettlement = group.settlements.some(
    (settlement) =>
      settlement.status === "pending" &&
      (settlement.userId === session.user.id ||
        settlement.toUserId === session.user.id),
  );
  if ((balances.netPaise[session.user.id] ?? 0n) !== 0n || pendingSettlement) {
    return NextResponse.json(
      {
        error: {
          code: "UNSETTLED_BALANCE",
          message:
            "Settle your group balance and confirm pending payments before leaving.",
        },
      },
      { status: 409 },
    );
  }
  const result = await prisma.groupMember.deleteMany({
    where: { groupId, userId: session.user.id },
  });
  if (result.count === 0) {
    return NextResponse.json(
      {
        error: {
          code: "NOT_FOUND",
          message: "You are not a member of this group.",
        },
      },
      { status: 404 },
    );
  }
  return NextResponse.json({ data: { left: true } });
}
