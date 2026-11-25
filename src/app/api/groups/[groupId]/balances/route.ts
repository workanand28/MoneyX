import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import {
  calculateGroupBalances,
  collectBalanceMemberIds,
} from "@/lib/balances";
import { prisma } from "@/lib/prisma";

export async function GET(
  _request: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Sign in to view balances." } },
      { status: 401 },
    );
  }
  const { groupId } = await context.params;
  const group = await prisma.group.findFirst({
    where: { id: groupId, members: { some: { userId: session.user.id } } },
    select: {
      members: {
        orderBy: { id: "asc" },
        select: { userId: true, user: { select: { name: true } } },
      },
      billSplits: {
        select: {
          payerId: true,
          bill: { select: { totalPaise: true } },
          shares: { select: { userId: true, sharePaise: true } },
        },
      },
      settlements: {
        where: { status: "settled" },
        select: { userId: true, toUserId: true, amountPaise: true },
      },
    },
  });
  if (!group) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "You are not a group member." } },
      { status: 403 },
    );
  }

  const splits = group.billSplits.map((split) => ({
    payerId: split.payerId,
    totalPaise: split.bill.totalPaise,
    shares: split.shares,
  }));
  const settlements = group.settlements.map((settlement) => ({
    fromUserId: settlement.userId,
    toUserId: settlement.toUserId,
    amountPaise: settlement.amountPaise,
  }));
  const members = collectBalanceMemberIds({
    members: group.members.map(({ userId }) => ({ id: userId })),
    splits,
    settlements,
  });
  const result = calculateGroupBalances(members, splits, settlements);
  const names = new Map(
    group.members.map(({ userId, user }) => [userId, user.name]),
  );
  const pending = await prisma.settlement.findMany({
    where: { groupId, status: "pending" },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      userId: true,
      toUserId: true,
      amountPaise: true,
      recipientVpa: true,
      senderConfirmedAt: true,
      recipientConfirmedAt: true,
      user: { select: { name: true } },
      recipient: { select: { name: true } },
    },
  });

  return NextResponse.json({
    data: {
      balances: Object.entries(result.netPaise).map(
        ([userId, amountPaise]) => ({
          userId,
          name: names.get(userId) ?? "Member",
          amountPaise: amountPaise.toString(),
        }),
      ),
      transfers: result.transfers.map((transfer) => ({
        ...transfer,
        fromName: names.get(transfer.fromUserId) ?? "Member",
        toName: names.get(transfer.toUserId) ?? "Member",
        amountPaise: transfer.amountPaise.toString(),
      })),
      pendingSettlements: pending.map((settlement) => ({
        id: settlement.id,
        fromUserId: settlement.userId,
        toUserId: settlement.toUserId,
        fromName: settlement.user.name,
        toName: settlement.recipient.name,
        amountPaise: settlement.amountPaise.toString(),
        recipientVpa: settlement.recipientVpa,
        senderConfirmed: settlement.senderConfirmedAt !== null,
        recipientConfirmed: settlement.recipientConfirmedAt !== null,
      })),
    },
  });
}
