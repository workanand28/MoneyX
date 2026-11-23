import { Prisma } from "@prisma/client";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import {
  errorResponse,
  getFieldErrors,
  validationError,
} from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { getCycleBounds } from "@/lib/cycle";
import { billListQuerySchema, billSaveSchema } from "@/lib/bills/schema";
import { billSelect, serializeBill } from "@/lib/bills/serialize";
import { prisma } from "@/lib/prisma";
import { limitBillCreation } from "@/lib/rate-limit";

function normalizeMerchant(merchant: string): string {
  return merchant.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-IN");
}

function serializeBillDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function savedResponse(id: string, status = 201) {
  return NextResponse.json({ data: { id } }, { status });
}

function clientIdConflictResponse(id: string) {
  return NextResponse.json(
    {
      error: {
        code: "CLIENT_ID_CONFLICT",
        message: "This client ID has already been used to save a bill.",
      },
      data: { id },
    },
    { status: 409 },
  );
}

export async function GET(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return errorResponse(401, "UNAUTHORIZED", "Sign in to view your bills.");
  }
  const parsed = billListQuerySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!parsed.success) {
    return validationError(parsed.error, "Invalid bill filters.");
  }

  const { cycle, category, cursor, limit } = parsed.data;
  const userId = session.user.id;
  const profile = cycle
    ? await prisma.profile.findUnique({
        where: { userId },
        select: { cycleDay: true },
      })
    : null;
  const bounds = cycle ? getCycleBounds(cycle, profile?.cycleDay ?? 1) : null;
  // Fetch one extra row to learn whether another page follows.
  const bills = await prisma.bill.findMany({
    where: {
      userId,
      ...(bounds ? { billDate: { gte: bounds.start, lt: bounds.end } } : {}),
      ...(category
        ? { items: { some: { category: { slug: category } } } }
        : {}),
    },
    orderBy: [{ billDate: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: billSelect,
  });
  const page = bills.slice(0, limit);
  return NextResponse.json({
    data: {
      bills: page.map(serializeBill),
      nextCursor: bills.length > limit ? (page.at(-1)?.id ?? null) : null,
    },
  });
}

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      {
        error: {
          code: "UNAUTHORIZED",
          message: "Sign in to save a bill.",
        },
      },
      { status: 401 },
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

  const parsed = billSaveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid bill data.",
          fields: getFieldErrors(parsed.error),
        },
      },
      { status: 422 },
    );
  }

  const input = parsed.data;
  const existingByClientId = await prisma.bill.findUnique({
    where: {
      userId_clientId: {
        userId: session.user.id,
        clientId: input.clientId,
      },
    },
    select: { id: true },
  });
  if (existingByClientId)
    return clientIdConflictResponse(existingByClientId.id);

  const limited = await limitBillCreation(session.user.id);
  if (limited) return limited;

  const categoryIds = [
    ...new Set(
      input.items.flatMap((item) =>
        item.categoryId === null ? [] : [item.categoryId],
      ),
    ),
  ];
  if (categoryIds.length) {
    const categories = await prisma.category.findMany({
      where: { id: { in: categoryIds } },
      select: { id: true },
    });
    if (categories.length !== categoryIds.length) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_CATEGORY",
            message: "One or more selected categories no longer exist.",
          },
        },
        { status: 422 },
      );
    }
  }

  const billDate = new Date(`${input.billDate}T00:00:00.000Z`);
  const nextDate = new Date(billDate.getTime() + 24 * 60 * 60 * 1000);
  const possibleDuplicates = await prisma.bill.findMany({
    where: {
      userId: session.user.id,
      totalPaise: BigInt(input.totalPaise),
      billDate: { gte: billDate, lt: nextDate },
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      merchant: true,
      billDate: true,
      totalPaise: true,
    },
  });
  const duplicate = possibleDuplicates.find(
    (bill) =>
      normalizeMerchant(bill.merchant) === normalizeMerchant(input.merchant),
  );
  if (duplicate && !input.confirmDuplicate) {
    return NextResponse.json(
      {
        error: {
          code: "DUPLICATE_BILL",
          message:
            "A bill with this merchant, total, and date is already saved.",
          match: {
            id: duplicate.id,
            merchant: duplicate.merchant,
            billDate: serializeBillDate(duplicate.billDate),
            totalPaise: duplicate.totalPaise.toString(),
          },
        },
      },
      { status: 409 },
    );
  }

  try {
    const bill = await prisma.bill.create({
      data: {
        clientId: input.clientId,
        userId: session.user.id,
        merchant: input.merchant,
        billDate,
        source: input.source,
        totalPaise: BigInt(input.totalPaise),
        ocrConfidence: input.ocrConfidence,
        items: {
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
        charges: {
          create: input.charges.map((charge) => ({
            kind: charge.kind,
            amountPaise: BigInt(charge.amountPaise),
          })),
        },
        // True Spend reads Share rows; splitting the bill replaces this one.
        shares: {
          create: {
            userId: session.user.id,
            sharePaise: BigInt(input.totalPaise),
          },
        },
      },
      select: { id: true },
    });

    return savedResponse(bill.id);
  } catch (cause) {
    if (
      cause instanceof Prisma.PrismaClientKnownRequestError &&
      cause.code === "P2002"
    ) {
      const existing = await prisma.bill.findUnique({
        where: {
          userId_clientId: {
            userId: session.user.id,
            clientId: input.clientId,
          },
        },
        select: { id: true },
      });
      if (existing) return clientIdConflictResponse(existing.id);
    }
    throw cause;
  }
}
