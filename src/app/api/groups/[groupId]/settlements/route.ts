import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getFieldErrors } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import {
  calculateGroupBalances,
  collectBalanceMemberIds,
} from "@/lib/balances";
import { createUpiPaymentLink } from "@/lib/upi";
import { createSettlementSchema } from "@/lib/groups/schema";
import { prisma } from "@/lib/prisma";
import { limitWrites } from "@/lib/rate-limit";

export async function POST(
  request: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Sign in to settle up." } },
      { status: 401 },
    );
  }
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;
  const { groupId } = await context.params;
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
  const parsed = createSettlementSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid settlement request.",
          fields: getFieldErrors(parsed.error),
        },
      },
      { status: 422 },
    );
  }

  const createSettlement = () =>
    prisma.$transaction(
      async (transaction) => {
        const group = await transaction.group.findFirst({
          where: {
            id: groupId,
            members: { some: { userId: session.user.id } },
          },
          select: {
            members: {
              select: {
                userId: true,
                user: {
                  select: {
                    name: true,
                    profile: { select: { upiVpa: true } },
                  },
                },
              },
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
        if (!group) return { error: "FORBIDDEN" as const };

        const creditor = group.members.find(
          ({ userId }) => userId === parsed.data.toUserId,
        );
        if (!creditor || creditor.userId === session.user.id) {
          return { error: "INVALID_RECIPIENT" as const };
        }
        const existing = await transaction.settlement.findUnique({
          where: {
            userId_clientId: {
              userId: session.user.id,
              clientId: parsed.data.clientId,
            },
          },
          select: {
            id: true,
            groupId: true,
            toUserId: true,
            amountPaise: true,
            status: true,
            recipientVpa: true,
            recipient: { select: { name: true } },
          },
        });
        if (existing) {
          if (
            existing.status === "cancelled" ||
            existing.groupId !== groupId ||
            existing.toUserId !== creditor.userId ||
            existing.amountPaise !== BigInt(parsed.data.amountPaise)
          ) {
            return { error: "CLIENT_ID_CONFLICT" as const };
          }
          const existingVpa =
            existing.recipientVpa ?? creditor.user.profile?.upiVpa;
          if (!existingVpa) return { error: "MISSING_VPA" as const };
          return {
            settlementId: existing.id,
            amountPaise: existing.amountPaise,
            upiUrl: createUpiPaymentLink({
              vpa: existingVpa,
              name: existing.recipient.name,
              amountPaise: existing.amountPaise,
            }),
            replay: true,
          };
        }
        const vpa = creditor.user.profile?.upiVpa;
        if (!vpa) return { error: "MISSING_VPA" as const };
        const amountPaise = BigInt(parsed.data.amountPaise);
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
        const balanceMembers = collectBalanceMemberIds({
          members: group.members.map(({ userId }) => ({ id: userId })),
          splits,
          settlements,
        });
        const balances = calculateGroupBalances(
          balanceMembers,
          splits,
          settlements,
        );
        const suggestedTransfer = balances.transfers.find(
          (transfer) =>
            transfer.fromUserId === session.user.id &&
            transfer.toUserId === creditor.userId,
        );
        if (!suggestedTransfer || amountPaise > suggestedTransfer.amountPaise) {
          return { error: "AMOUNT_EXCEEDS_BALANCE" as const };
        }

        const openSettlement = await transaction.settlement.findFirst({
          where: {
            groupId,
            status: "pending",
            OR: [
              { userId: session.user.id, toUserId: creditor.userId },
              { userId: creditor.userId, toUserId: session.user.id },
            ],
          },
          select: { id: true },
        });
        if (openSettlement)
          return { error: "PENDING_SETTLEMENT_EXISTS" as const };

        const settlement = await transaction.settlement.create({
          data: {
            clientId: parsed.data.clientId,
            groupId,
            userId: session.user.id,
            toUserId: creditor.userId,
            amountPaise,
            recipientVpa: vpa,
          },
          select: { id: true },
        });
        return {
          settlementId: settlement.id,
          amountPaise,
          upiUrl: createUpiPaymentLink({
            vpa,
            name: creditor.user.name,
            amountPaise,
          }),
          replay: false,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  let result: Awaited<ReturnType<typeof createSettlement>>;
  try {
    result = await createSettlement();
  } catch (cause) {
    if (
      cause instanceof Prisma.PrismaClientKnownRequestError &&
      cause.code === "P2034"
    ) {
      return NextResponse.json(
        {
          error: {
            code: "SETTLEMENT_CONFLICT",
            message:
              "Another payment changed the balance. Refresh and try again.",
          },
        },
        { status: 409 },
      );
    }
    throw cause;
  }

  if ("error" in result && result.error) {
    const errors = {
      FORBIDDEN: { status: 403, message: "You are not a group member." },
      INVALID_RECIPIENT: {
        status: 422,
        message: "Choose another group member who is owed money.",
      },
      MISSING_VPA: {
        status: 422,
        message: "The recipient must add a UPI ID before you can pay them.",
      },
      AMOUNT_EXCEEDS_BALANCE: {
        status: 422,
        message: "Payment exceeds the amount currently owed.",
      },
      CLIENT_ID_CONFLICT: {
        status: 409,
        message: "This client ID was already used for a different payment.",
      },
      PENDING_SETTLEMENT_EXISTS: {
        status: 409,
        message:
          "A payment between these members is already awaiting confirmation.",
      },
    } as const;
    const error = errors[result.error];
    return NextResponse.json(
      { error: { code: result.error, message: error.message } },
      { status: error.status },
    );
  }
  return NextResponse.json(
    {
      data: {
        settlementId: result.settlementId,
        amountPaise: result.amountPaise.toString(),
        upiUrl: result.upiUrl,
      },
    },
    { status: result.replay ? 200 : 201 },
  );
}
