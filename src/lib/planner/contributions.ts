import type { Prisma } from "@prisma/client";
import { formatRupees } from "../money";

export type ContributionOutcome =
  | { status: "added"; id: string; alreadySavedPaise: bigint }
  | { status: "not_found" }
  | { status: "over_target"; name: string; remainingPaise: bigint };

/**
 * Adds savings to one of the user's goals, never past its target. The check
 * and the increment are one statement, so two at once cannot both overshoot.
 */
export async function addContribution(
  transaction: Prisma.TransactionClient,
  input: {
    userId: string;
    goalId: string;
    clientId: string;
    amountPaise: bigint;
    contributedAt?: Date;
  },
): Promise<ContributionOutcome> {
  const { userId, goalId, amountPaise } = input;
  const [updated] = await transaction.$queryRaw<
    { alreadySavedPaise: bigint }[]
  >`
    UPDATE "Goal"
    SET "alreadySavedPaise" = "alreadySavedPaise" + ${amountPaise},
        "updatedAt" = NOW()
    WHERE "id" = ${goalId}
      AND "userId" = ${userId}
      AND "alreadySavedPaise" + ${amountPaise} <= "targetPaise"
    RETURNING "alreadySavedPaise"`;
  if (!updated) {
    const goal = await transaction.goal.findFirst({
      where: { id: goalId, userId },
      select: { name: true, targetPaise: true, alreadySavedPaise: true },
    });
    if (!goal) return { status: "not_found" };
    const remainingPaise = goal.targetPaise - goal.alreadySavedPaise;
    return {
      status: "over_target",
      name: goal.name,
      remainingPaise: remainingPaise > 0n ? remainingPaise : 0n,
    };
  }
  const contribution = await transaction.contribution.create({
    data: {
      clientId: input.clientId,
      userId,
      goalId,
      amountPaise,
      ...(input.contributedAt ? { contributedAt: input.contributedAt } : {}),
    },
    select: { id: true },
  });
  return {
    status: "added",
    id: contribution.id,
    alreadySavedPaise: BigInt(updated.alreadySavedPaise),
  };
}

/**
 * Takes back savings that were logged by mistake. The goal's saved amount
 * drops by the same amount, but never below zero, as it may have been edited.
 */
export async function removeContribution(
  transaction: Prisma.TransactionClient,
  input: { userId: string; goalId: string; contributionId: string },
): Promise<{ alreadySavedPaise: bigint } | null> {
  const contribution = await transaction.contribution.findFirst({
    where: {
      id: input.contributionId,
      goalId: input.goalId,
      userId: input.userId,
    },
    select: { id: true, amountPaise: true },
  });
  if (!contribution) return null;
  // Deleting first means a second undo at the same time finds nothing.
  const deleted = await transaction.contribution.deleteMany({
    where: { id: contribution.id },
  });
  if (deleted.count === 0) return null;
  const [updated] = await transaction.$queryRaw<
    { alreadySavedPaise: bigint }[]
  >`
    UPDATE "Goal"
    SET "alreadySavedPaise" = GREATEST(0, "alreadySavedPaise" - ${contribution.amountPaise}),
        "updatedAt" = NOW()
    WHERE "id" = ${input.goalId} AND "userId" = ${input.userId}
    RETURNING "alreadySavedPaise"`;
  return { alreadySavedPaise: BigInt(updated?.alreadySavedPaise ?? 0n) };
}

export function overTargetMessage(name: string, remainingPaise: bigint) {
  return remainingPaise === 0n
    ? `${name} is already fully saved.`
    : `Only ${formatRupees(remainingPaise)} is left to save for ${name}.`;
}
