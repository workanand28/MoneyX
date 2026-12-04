import { Prisma } from "@prisma/client";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { errorResponse, getFieldErrors } from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { groupSplitSchema } from "@/lib/groups/schema";
import { BILL_TOTAL_TOLERANCE_PAISE } from "@/lib/ocr/validate";
import { splitBill, SplitError } from "@/lib/split";
import { prisma } from "@/lib/prisma";
import { limitWrites } from "@/lib/rate-limit";

function isCategoryRuleMode(mode: string): mode is "exclude" | "ratio" {
  return mode === "exclude" || mode === "ratio";
}

export async function POST(
  request: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Sign in to split a bill." } },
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
      id: true,
      members: { select: { id: true, userId: true } },
      rules: {
        select: {
          categoryId: true,
          member: { select: { userId: true } },
          mode: true,
          ratio: true,
        },
      },
    },
  });
  if (!group) {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "You are not a group member." } },
      { status: 403 },
    );
  }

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
  const parsed = groupSplitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid split request.",
          fields: getFieldErrors(parsed.error),
        },
      },
      { status: 422 },
    );
  }

  const bill = await prisma.bill.findFirst({
    where: { id: parsed.data.billId, userId: session.user.id },
    select: {
      id: true,
      totalPaise: true,
      items: {
        select: {
          id: true,
          amountPaise: true,
          categoryId: true,
        },
      },
      charges: { select: { amountPaise: true } },
    },
  });
  if (!bill) {
    return NextResponse.json(
      {
        error: {
          code: "NOT_FOUND",
          message: "Bill not found or you are not its payer.",
        },
      },
      { status: 404 },
    );
  }

  const categoryRules = [];
  for (const rule of group.rules) {
    if (!rule.categoryId) continue;
    if (!isCategoryRuleMode(rule.mode)) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_GROUP_RULE",
            message: "A stored category rule has an unsupported mode.",
          },
        },
        { status: 500 },
      );
    }
    categoryRules.push({
      categoryId: rule.categoryId,
      memberId: rule.member.userId,
      mode: rule.mode,
      ratio: rule.ratio,
    });
  }

  const requestedAssignments = parsed.data.itemAssignments ?? [];
  const assignmentIds = requestedAssignments.map(({ itemId }) => itemId);
  if (
    new Set(assignmentIds).size !== assignmentIds.length ||
    requestedAssignments.some(
      ({ itemId }) => !bill.items.some((item) => item.id === itemId),
    )
  ) {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_ASSIGNMENT",
          message:
            "An item assignment references an unknown or duplicate item.",
        },
      },
      { status: 422 },
    );
  }

  // Bills may be saved up to ₹1 off their printed total; spread that rounding
  // difference like a charge so the shares still sum to the total.
  const unroundedTotalPaise = [...bill.items, ...bill.charges].reduce(
    (sum, { amountPaise }) => sum + amountPaise,
    0n,
  );
  const roundingPaise = bill.totalPaise - unroundedTotalPaise;
  const withinTolerance =
    roundingPaise >= -BILL_TOTAL_TOLERANCE_PAISE &&
    roundingPaise <= BILL_TOTAL_TOLERANCE_PAISE;

  let result;
  try {
    result = splitBill({
      members: group.members.map(({ userId }) => ({ id: userId })),
      payerId: session.user.id,
      mode: parsed.data.mode,
      items: bill.items.map((item) => ({
        id: item.id,
        amountPaise: item.amountPaise,
        categoryId: item.categoryId,
      })),
      charges:
        roundingPaise !== 0n && withinTolerance
          ? [...bill.charges, { amountPaise: roundingPaise }]
          : bill.charges,
      ...(parsed.data.shares ? { shares: parsed.data.shares } : {}),
      ...(parsed.data.percentages
        ? { percentages: parsed.data.percentages }
        : {}),
      ...(parsed.data.itemAssignments
        ? { itemAssignments: parsed.data.itemAssignments }
        : {}),
      categoryRules,
    });
  } catch (cause) {
    if (cause instanceof SplitError) {
      return NextResponse.json(
        { error: { code: "INVALID_SPLIT", message: cause.message } },
        { status: 422 },
      );
    }
    throw cause;
  }

  if (result.totalPaise !== bill.totalPaise) {
    return NextResponse.json(
      {
        error: {
          code: "BILL_TOTAL_MISMATCH",
          message: "Stored bill items and charges do not match its total.",
        },
      },
      { status: 422 },
    );
  }

  const split = await prisma.$transaction(async (transaction) => {
    const existing = await transaction.billSplit.findUnique({
      where: { billId: bill.id },
      select: { id: true, groupId: true },
    });
    if (existing && existing.groupId !== groupId) {
      return null;
    }

    const savedSplit = await transaction.billSplit.upsert({
      where: { billId: bill.id },
      update: { payerId: session.user.id, mode: parsed.data.mode },
      create: {
        billId: bill.id,
        groupId,
        payerId: session.user.id,
        mode: parsed.data.mode,
      },
      select: { id: true },
    });
    await transaction.share.deleteMany({ where: { billId: bill.id } });
    await transaction.share.createMany({
      data: Object.entries(result.shares).map(([userId, sharePaise]) => ({
        billId: bill.id,
        userId,
        splitId: savedSplit.id,
        sharePaise,
      })),
    });
    return savedSplit;
  });
  if (!split) {
    return NextResponse.json(
      {
        error: {
          code: "SPLIT_CONFLICT",
          message: "This bill is already split with another group.",
        },
      },
      { status: 409 },
    );
  }

  return NextResponse.json({
    data: {
      billId: bill.id,
      groupId,
      totalPaise: result.totalPaise.toString(),
      shares: Object.fromEntries(
        Object.entries(result.shares).map(([userId, amount]) => [
          userId,
          amount.toString(),
        ]),
      ),
    },
  });
}

/** Undoes a split: the bill becomes the payer's own spending again. */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return errorResponse(401, "UNAUTHORIZED", "Sign in to remove a split.");
  }
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;
  const userId = session.user.id;
  const { groupId } = await context.params;
  const billId = new URL(request.url).searchParams.get("billId") ?? "";

  let result: "REMOVED" | "FORBIDDEN" | "PENDING";
  try {
    result = await prisma.$transaction(
      async (transaction) => {
        const split = await transaction.billSplit.findUnique({
          where: { billId },
          select: {
            id: true,
            groupId: true,
            payerId: true,
            bill: { select: { totalPaise: true } },
          },
        });
        if (split?.groupId !== groupId || split.payerId !== userId) {
          return "FORBIDDEN";
        }
        // A pending payment was sized from balances that include this split.
        const pending = await transaction.settlement.count({
          where: { groupId, status: "pending" },
        });
        if (pending > 0) return "PENDING";

        await transaction.share.deleteMany({ where: { billId } });
        await transaction.billSplit.delete({ where: { id: split.id } });
        await transaction.share.create({
          data: { billId, userId, sharePaise: split.bill.totalPaise },
        });
        return "REMOVED";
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
        "SPLIT_CONFLICT",
        "This group changed at the same time. Refresh and try again.",
      );
    }
    throw cause;
  }

  if (result === "FORBIDDEN") {
    return errorResponse(
      403,
      "FORBIDDEN",
      "Only the bill's payer can remove its split.",
    );
  }
  if (result === "PENDING") {
    return errorResponse(
      409,
      "PENDING_SETTLEMENT_EXISTS",
      "Confirm or cancel this group's pending payments first.",
    );
  }
  return NextResponse.json({ data: { removed: true } });
}
