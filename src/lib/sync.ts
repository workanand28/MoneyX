import { Prisma } from "@prisma/client";
import type { z } from "zod";
import { billSaveSchema, type BillSaveInput } from "./bills/schema";
import { areCategoriesUsable } from "./categories";
import { prisma } from "./prisma";
import {
  offlineBillEditSchema,
  offlineContributionSchema,
  type SyncOperation,
  type SyncResult,
} from "./sync-schema";

type Outcome =
  | { status: "saved" | "duplicate" | "stale"; id: string }
  | { status: "rejected"; message: string };

const rejected = (message: string): Outcome => ({
  status: "rejected",
  message,
});

function invalid(error: z.ZodError, fallback: string): Outcome {
  return rejected(error.issues[0]?.message ?? fallback);
}

function isPrismaError(cause: unknown, code: string) {
  return (
    cause instanceof Prisma.PrismaClientKnownRequestError && cause.code === code
  );
}

/** A category that is gone, or is another user's own. */
async function hasMissingCategory(
  userId: string,
  items: BillSaveInput["items"],
) {
  const ids = items.flatMap(({ categoryId }) => categoryId ?? []);
  return !(await areCategoriesUsable(userId, ids));
}

const missingCategory = rejected(
  "A category on this bill no longer exists. Add the bill again.",
);

function itemRows(items: BillSaveInput["items"]) {
  return items.map((item) => ({
    name: item.name,
    qty: item.qty,
    unitPricePaise: BigInt(item.unitPricePaise),
    amountPaise: BigInt(item.amountPaise),
    ...(item.categoryId
      ? { category: { connect: { id: item.categoryId } } }
      : {}),
  }));
}

function chargeRows(charges: BillSaveInput["charges"]) {
  return charges.map((charge) => ({
    kind: charge.kind,
    amountPaise: BigInt(charge.amountPaise),
  }));
}

async function createBill(
  userId: string,
  clientId: string,
  payload: unknown,
): Promise<Outcome> {
  const parsed = billSaveSchema.safeParse(payload);
  if (!parsed.success) return invalid(parsed.error, "Invalid bill data.");
  const input = parsed.data;
  if (input.clientId !== clientId) {
    return rejected("This bill's client IDs do not match.");
  }

  // The client ID is the bill's identity. The saved copy may have been edited
  // since, so its details are not compared.
  const findExisting = () =>
    prisma.bill.findUnique({
      where: { userId_clientId: { userId, clientId } },
      select: { id: true },
    });
  const existing = await findExisting();
  if (existing) return { status: "duplicate", id: existing.id };
  if (await hasMissingCategory(userId, input.items)) return missingCategory;

  const totalPaise = BigInt(input.totalPaise);
  try {
    const bill = await prisma.bill.create({
      data: {
        clientId,
        userId,
        merchant: input.merchant,
        billDate: new Date(`${input.billDate}T00:00:00.000Z`),
        source: input.source,
        totalPaise,
        ocrConfidence: input.ocrConfidence,
        items: { create: itemRows(input.items) },
        charges: { create: chargeRows(input.charges) },
        // True Spend reads Share rows; splitting the bill replaces this one.
        shares: { create: { userId, sharePaise: totalPaise } },
      },
      select: { id: true },
    });
    return { status: "saved", id: bill.id };
  } catch (cause) {
    // Another tab or the service worker sent the same bill at the same time.
    const winner = isPrismaError(cause, "P2002") ? await findExisting() : null;
    if (winner) return { status: "duplicate", id: winner.id };
    throw cause;
  }
}

async function createContribution(
  userId: string,
  clientId: string,
  payload: unknown,
  now: Date,
): Promise<Outcome> {
  const parsed = offlineContributionSchema.safeParse(payload);
  if (!parsed.success) return invalid(parsed.error, "Invalid contribution.");
  const { goalId } = parsed.data;
  if (parsed.data.clientId !== clientId) {
    return rejected("This contribution's client IDs do not match.");
  }
  const amountPaise = BigInt(parsed.data.amountPaise);

  const findExisting = async (): Promise<Outcome | null> => {
    const existing = await prisma.contribution.findUnique({
      where: { userId_clientId: { userId, clientId } },
      select: { id: true, goalId: true, amountPaise: true },
    });
    if (!existing) return null;
    return existing.goalId === goalId && existing.amountPaise === amountPaise
      ? { status: "duplicate", id: existing.id }
      : rejected("This client ID was used for a different contribution.");
  };
  const existing = await findExisting();
  if (existing) return existing;

  try {
    return await prisma.$transaction(async (transaction): Promise<Outcome> => {
      const goal = await transaction.goal.findFirst({
        where: { id: goalId, userId },
        select: { id: true },
      });
      if (!goal) return rejected("This goal no longer exists.");
      const recordedAt = new Date(parsed.data.contributedAt);
      const contribution = await transaction.contribution.create({
        data: {
          clientId,
          userId,
          goalId,
          amountPaise,
          contributedAt: recordedAt > now ? now : recordedAt,
        },
        select: { id: true },
      });
      await transaction.goal.update({
        where: { id: goalId },
        data: { alreadySavedPaise: { increment: amountPaise } },
      });
      return { status: "saved", id: contribution.id };
    });
  } catch (cause) {
    const winner = isPrismaError(cause, "P2002") ? await findExisting() : null;
    if (winner) return winner;
    throw cause;
  }
}

async function updateBill(
  userId: string,
  payload: unknown,
  now: Date,
): Promise<Outcome> {
  const parsed = offlineBillEditSchema.safeParse(payload);
  if (!parsed.success) return invalid(parsed.error, "Invalid bill edit.");
  const { billId, changes } = parsed.data;
  if (changes.items && (await hasMissingCategory(userId, changes.items))) {
    return missingCategory;
  }
  // A device clock that runs fast must not block later edits from elsewhere.
  const editedAt = new Date(
    Math.min(new Date(parsed.data.updatedAt).getTime(), now.getTime()),
  );

  return prisma.$transaction(
    async (transaction): Promise<Outcome> => {
      const current = await transaction.bill.findFirst({
        where: { id: billId, userId },
        select: { updatedAt: true, split: { select: { id: true } } },
      });
      if (!current) return rejected("This bill no longer exists.");
      if (editedAt <= current.updatedAt) return { status: "stale", id: billId };
      if (current.split) {
        return rejected(
          "This bill is split with a group. Remove the split, then edit it.",
        );
      }
      if (changes.totalPaise !== undefined) {
        const sharePaise = BigInt(changes.totalPaise);
        await transaction.share.upsert({
          where: { billId_userId: { billId, userId } },
          update: { sharePaise },
          create: { billId, userId, sharePaise },
        });
      }
      await transaction.bill.update({
        where: { id: billId },
        data: {
          updatedAt: editedAt,
          ...(changes.merchant !== undefined
            ? { merchant: changes.merchant }
            : {}),
          ...(changes.billDate !== undefined
            ? { billDate: new Date(`${changes.billDate}T00:00:00.000Z`) }
            : {}),
          ...(changes.totalPaise !== undefined
            ? { totalPaise: BigInt(changes.totalPaise) }
            : {}),
          ...(changes.items
            ? { items: { deleteMany: {}, create: itemRows(changes.items) } }
            : {}),
          ...(changes.charges
            ? {
                charges: {
                  deleteMany: {},
                  create: chargeRows(changes.charges),
                },
              }
            : {}),
        },
      });
      return { status: "saved", id: billId };
    },
    // The same protection as an online edit against a concurrent split.
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

/** Applies one offline write. Sending it again never applies it twice. */
export async function applySyncOperation(
  userId: string,
  { clientId, op, payload }: SyncOperation,
  now = new Date(),
): Promise<SyncResult> {
  try {
    const outcome =
      op === "bill.create"
        ? await createBill(userId, clientId, payload)
        : op === "bill.update"
          ? await updateBill(userId, payload, now)
          : await createContribution(userId, clientId, payload, now);
    return { clientId, ...outcome };
  } catch (cause) {
    console.error(`Sync ${op} failed:`, cause);
    return { clientId, status: "retry" };
  }
}
