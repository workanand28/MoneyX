import { Prisma } from "@prisma/client";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import {
  errorResponse,
  invalidJsonError,
  readJsonBody,
  validationError,
} from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { areCategoriesUsable } from "@/lib/categories";
import { billSelect, serializeBill } from "@/lib/bills/serialize";
import { billUpdateSchema } from "@/lib/bills/schema";
import { prisma } from "@/lib/prisma";
import { limitWrites } from "@/lib/rate-limit";

type RouteContext = { params: Promise<{ id: string }> };

async function getUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user.id ?? null;
}

function unauthorized() {
  return errorResponse(401, "UNAUTHORIZED", "Sign in to access this bill.");
}

// Missing and not-owned bills answer alike, so callers cannot probe which exist.
function forbidden() {
  return errorResponse(
    403,
    "FORBIDDEN",
    "You do not have access to this bill.",
  );
}

function billIsSplit() {
  return errorResponse(
    409,
    "BILL_IS_SPLIT",
    "This bill is split with a group. Remove the split in Groups first.",
  );
}

/** Maps a lost race with a concurrent split or edit to a retryable 409. */
async function runExclusive<Result>(
  operation: (transaction: Prisma.TransactionClient) => Promise<Result>,
): Promise<Result | "CONFLICT"> {
  try {
    return await prisma.$transaction(operation, {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
  } catch (cause) {
    if (
      cause instanceof Prisma.PrismaClientKnownRequestError &&
      cause.code === "P2034"
    ) {
      return "CONFLICT";
    }
    throw cause;
  }
}

function conflict() {
  return errorResponse(
    409,
    "BILL_CONFLICT",
    "This bill changed at the same time. Refresh and try again.",
  );
}

export async function GET(_request: Request, context: RouteContext) {
  const userId = await getUserId();
  if (!userId) return unauthorized();

  const { id } = await context.params;
  const bill = await prisma.bill.findUnique({
    where: { id },
    select: { ...billSelect, userId: true },
  });
  if (bill?.userId !== userId) return forbidden();

  return NextResponse.json({ data: serializeBill(bill) });
}

export async function PATCH(request: Request, context: RouteContext) {
  const userId = await getUserId();
  if (!userId) return unauthorized();
  const limited = await limitWrites(userId);
  if (limited) return limited;

  const body = await readJsonBody(request);
  if (body === undefined) return invalidJsonError();
  const parsed = billUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return validationError(
      parsed.error,
      parsed.error.issues[0]?.message ?? "Invalid bill data.",
    );
  }

  const input = parsed.data;
  const categoryIds = [
    ...new Set(
      (input.items ?? []).flatMap(({ categoryId }) => categoryId ?? []),
    ),
  ];
  if (!(await areCategoriesUsable(userId, categoryIds))) {
    return errorResponse(
      422,
      "INVALID_CATEGORY",
      "One or more selected categories no longer exist.",
    );
  }

  const { id } = await context.params;
  const result = await runExclusive(async (transaction) => {
    const existing = await transaction.bill.findUnique({
      where: { id },
      select: {
        userId: true,
        updatedAt: true,
        split: { select: { id: true } },
      },
    });
    if (existing?.userId !== userId) return "FORBIDDEN" as const;
    if (existing.split) return "BILL_IS_SPLIT" as const;
    if (
      input.updatedAt &&
      new Date(input.updatedAt).getTime() <= existing.updatedAt.getTime()
    ) {
      return "STALE" as const;
    }

    if (input.totalPaise !== undefined) {
      const sharePaise = BigInt(input.totalPaise);
      await transaction.share.upsert({
        where: { billId_userId: { billId: id, userId } },
        update: { sharePaise },
        create: { billId: id, userId, sharePaise },
      });
    }
    return transaction.bill.update({
      where: { id },
      data: {
        ...(input.updatedAt ? { updatedAt: new Date(input.updatedAt) } : {}),
        ...(input.merchant !== undefined ? { merchant: input.merchant } : {}),
        ...(input.billDate !== undefined
          ? { billDate: new Date(`${input.billDate}T00:00:00.000Z`) }
          : {}),
        ...(input.totalPaise !== undefined
          ? { totalPaise: BigInt(input.totalPaise) }
          : {}),
        ...(input.items
          ? {
              items: {
                deleteMany: {},
                create: input.items.map((item) => ({
                  name: item.name,
                  qty: item.qty,
                  unitPricePaise: BigInt(item.unitPricePaise),
                  amountPaise: BigInt(item.amountPaise),
                  ...(item.categoryId
                    ? { category: { connect: { id: item.categoryId } } }
                    : {}),
                })),
              },
            }
          : {}),
        ...(input.charges
          ? {
              charges: {
                deleteMany: {},
                create: input.charges.map((charge) => ({
                  kind: charge.kind,
                  amountPaise: BigInt(charge.amountPaise),
                })),
              },
            }
          : {}),
      },
      select: billSelect,
    });
  });

  if (result === "FORBIDDEN") return forbidden();
  if (result === "BILL_IS_SPLIT") return billIsSplit();
  if (result === "STALE") {
    return errorResponse(
      409,
      "BILL_STALE_UPDATE",
      "A newer version of this bill is already saved.",
    );
  }
  if (result === "CONFLICT") return conflict();
  return NextResponse.json({ data: serializeBill(result) });
}

export async function DELETE(_request: Request, context: RouteContext) {
  const userId = await getUserId();
  if (!userId) return unauthorized();
  const limited = await limitWrites(userId);
  if (limited) return limited;

  const { id } = await context.params;
  const result = await runExclusive(async (transaction) => {
    const existing = await transaction.bill.findUnique({
      where: { id },
      select: { userId: true, split: { select: { id: true } } },
    });
    if (existing?.userId !== userId) return "FORBIDDEN" as const;
    if (existing.split) return "BILL_IS_SPLIT" as const;
    await transaction.bill.delete({ where: { id } });
    return "DELETED" as const;
  });

  if (result === "FORBIDDEN") return forbidden();
  if (result === "BILL_IS_SPLIT") return billIsSplit();
  if (result === "CONFLICT") return conflict();
  return NextResponse.json({ data: { deleted: true } });
}
