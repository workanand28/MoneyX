import { Prisma } from "@prisma/client";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { limitWrites } from "@/lib/rate-limit";

type Outcome =
  | { status: "removed"; undoneSplits: number }
  | { status: "error"; code: number; error: string; message: string };

const fail = (code: number, error: string, message: string): Outcome => ({
  status: "error",
  code,
  error,
  message,
});

/**
 * Removes someone from a group, such as a stranger who joined from a leaked
 * link. The bills they split onto the group go back to being their own, and
 * every earlier invite link stops working, so they cannot simply rejoin.
 */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ groupId: string; userId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return errorResponse(401, "UNAUTHORIZED", "Sign in to manage the group.");
  }
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;
  const managerId = session.user.id;
  const { groupId, userId: memberId } = await context.params;

  let outcome: Outcome;
  try {
    outcome = await prisma.$transaction(
      async (transaction): Promise<Outcome> => {
        const group = await transaction.group.findFirst({
          where: { id: groupId, members: { some: { userId: managerId } } },
          select: {
            createdById: true,
            members: { select: { userId: true } },
          },
        });
        if (!group) {
          return fail(404, "NOT_FOUND", "You are not a member of this group.");
        }
        // The creator runs the group; if they have left, any member does.
        const creatorIsMember = group.members.some(
          ({ userId }) => userId === group.createdById,
        );
        if (creatorIsMember && group.createdById !== managerId) {
          return fail(
            403,
            "FORBIDDEN",
            "Only the person who created the group can remove members.",
          );
        }
        if (memberId === managerId) {
          return fail(
            422,
            "CANNOT_REMOVE_SELF",
            "To leave the group yourself, use Leave group.",
          );
        }
        if (!group.members.some(({ userId }) => userId === memberId)) {
          return fail(404, "NOT_FOUND", "They are not in this group.");
        }
        // A pending payment was sized from balances this would change.
        const pending = await transaction.settlement.count({
          where: { groupId, status: "pending" },
        });
        if (pending > 0) {
          return fail(
            409,
            "PENDING_SETTLEMENT",
            "Confirm or cancel the group's pending payments first.",
          );
        }

        const splits = await transaction.billSplit.findMany({
          where: { groupId, payerId: memberId },
          select: {
            id: true,
            billId: true,
            bill: { select: { totalPaise: true } },
          },
        });
        if (splits.length) {
          const paid = await transaction.settlement.count({
            where: {
              groupId,
              status: "settled",
              OR: [{ userId: memberId }, { toUserId: memberId }],
            },
          });
          if (paid > 0) {
            return fail(
              409,
              "SETTLED_PAYMENTS",
              "Payments with them are already recorded in this group, so their bills cannot be undone. Ask them to settle up and leave.",
            );
          }
        }
        for (const split of splits) {
          await transaction.share.deleteMany({
            where: { billId: split.billId },
          });
          await transaction.billSplit.delete({ where: { id: split.id } });
          await transaction.share.create({
            data: {
              billId: split.billId,
              userId: memberId,
              sharePaise: split.bill.totalPaise,
            },
          });
        }
        await transaction.groupMember.delete({
          where: { groupId_userId: { groupId, userId: memberId } },
        });
        await transaction.group.update({
          where: { id: groupId },
          data: { inviteVersion: { increment: 1 } },
        });
        return { status: "removed", undoneSplits: splits.length };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (cause) {
    if (
      cause instanceof Prisma.PrismaClientKnownRequestError &&
      cause.code === "P2034"
    ) {
      return errorResponse(
        409,
        "GROUP_CONFLICT",
        "This group changed at the same time. Refresh and try again.",
      );
    }
    throw cause;
  }

  if (outcome.status === "error") {
    return errorResponse(outcome.code, outcome.error, outcome.message);
  }
  return NextResponse.json({
    data: { removed: true, undoneSplits: outcome.undoneSplits },
  });
}
