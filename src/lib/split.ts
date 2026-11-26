export type SplitMode = "equal" | "by_item" | "by_shares" | "by_percentage";

export type SplitMember = {
  id: string;
};

export type SplitItem = {
  id: string;
  amountPaise: bigint;
  categoryId: string | null;
};

export type SplitCharge = {
  amountPaise: bigint;
};

export type CategorySplitRule = {
  categoryId: string;
  memberId: string;
  mode: "exclude" | "ratio";
  ratio: number;
};

export type ItemAssignment = {
  itemId: string;
  memberIds: string[];
};

export type SplitBillInput = {
  members: readonly SplitMember[];
  payerId: string;
  mode: SplitMode;
  items: readonly SplitItem[];
  charges: readonly SplitCharge[];
  shares?: Readonly<Record<string, number>>;
  percentages?: Readonly<Record<string, number>>;
  itemAssignments?: readonly ItemAssignment[];
  categoryRules?: readonly CategorySplitRule[];
};

export type SplitBillResult = {
  shares: Record<string, bigint>;
  itemShares: Record<string, Record<string, bigint>>;
  chargeShares: Record<string, bigint>[];
  totalPaise: bigint;
};

export class SplitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SplitError";
  }
}

type Weight = {
  memberId: string;
  value: bigint;
};

function requireWeights(weights: Weight[], context: string): Weight[] {
  const eligible = weights.filter((weight) => weight.value > 0n);
  if (eligible.length === 0) {
    throw new SplitError(`${context} has no eligible members.`);
  }
  return eligible;
}

function allocateLargestRemainder(
  amountPaise: bigint,
  weights: readonly Weight[],
  payerId: string,
): Map<string, bigint> {
  const eligible = requireWeights([...weights], "Split");
  const totalWeight = eligible.reduce((sum, weight) => sum + weight.value, 0n);
  const allocations = new Map<string, bigint>();
  const remainders: { memberId: string; remainder: bigint }[] = [];
  let allocated = 0n;

  for (const weight of eligible) {
    const numerator = amountPaise * weight.value;
    const base = numerator / totalWeight;
    allocations.set(weight.memberId, base);
    allocated += base;
    remainders.push({
      memberId: weight.memberId,
      remainder: numerator % totalWeight,
    });
  }

  const payer = allocations.get(payerId);
  if (payer !== undefined) {
    allocations.set(payerId, payer + (amountPaise - allocated));
    return allocations;
  }

  remainders.sort((left, right) => {
    if (left.remainder !== right.remainder) {
      return left.remainder > right.remainder ? -1 : 1;
    }
    return left.memberId.localeCompare(right.memberId);
  });

  let remaining = amountPaise - allocated;
  for (const { memberId } of remainders) {
    if (remaining === 0n) break;
    allocations.set(memberId, allocations.get(memberId)! + 1n);
    remaining -= 1n;
  }

  return allocations;
}

function memberWeights(
  memberIds: readonly string[],
  values: Readonly<Record<string, number>> | undefined,
  context: string,
  requireComplete: boolean,
): Weight[] {
  const seen = new Set(memberIds);
  const weights = memberIds.map((memberId) => {
    const value = values?.[memberId] ?? 0;
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new SplitError(`${context} weights must be non-negative integers.`);
    }
    if (requireComplete && values?.[memberId] === undefined) {
      throw new SplitError(`${context} must specify every group member.`);
    }
    return { memberId, value: BigInt(value) };
  });

  if (values) {
    for (const memberId of Object.keys(values)) {
      if (!seen.has(memberId)) {
        throw new SplitError(`${context} references a non-member.`);
      }
    }
  }
  return weights;
}

function baseWeights(input: SplitBillInput, itemId: string): Weight[] {
  const memberIds = input.members.map((member) => member.id);
  switch (input.mode) {
    case "equal":
      return memberIds.map((memberId) => ({ memberId, value: 1n }));
    case "by_shares":
      return memberWeights(memberIds, input.shares, "Shares", true);
    case "by_percentage": {
      const weights = memberWeights(
        memberIds,
        input.percentages,
        "Percentages",
        true,
      );
      if (weights.reduce((sum, weight) => sum + weight.value, 0n) !== 100n) {
        throw new SplitError("Percentages must add up to 100.");
      }
      return weights;
    }
    case "by_item": {
      const assignment = input.itemAssignments?.find(
        (candidate) => candidate.itemId === itemId,
      );
      if (!assignment || assignment.memberIds.length === 0) {
        throw new SplitError(`Assign item ${itemId} to one or more members.`);
      }
      const assigned = new Set(assignment.memberIds);
      if (
        assigned.size !== assignment.memberIds.length ||
        assignment.memberIds.some((memberId) => !memberIds.includes(memberId))
      ) {
        throw new SplitError(
          `Item ${itemId} has an invalid member assignment.`,
        );
      }
      return memberIds.map((memberId) => ({
        memberId,
        value: assigned.has(memberId) ? 1n : 0n,
      }));
    }
  }
}

function weightsForCategory(input: SplitBillInput, item: SplitItem): Weight[] {
  const base = baseWeights(input, item.id);
  if (!item.categoryId) return base;

  const rules = input.categoryRules?.filter(
    (rule) => rule.categoryId === item.categoryId,
  );
  if (!rules?.length) return base;

  const memberIds = new Set(input.members.map((member) => member.id));
  const ruledMembers = new Set<string>();
  for (const rule of rules) {
    if (!memberIds.has(rule.memberId)) {
      throw new SplitError("A category rule references a non-member.");
    }
    if (ruledMembers.has(rule.memberId)) {
      throw new SplitError("A member can have only one rule per category.");
    }
    ruledMembers.add(rule.memberId);
    if (
      !Number.isSafeInteger(rule.ratio) ||
      rule.ratio < 0 ||
      (rule.mode === "exclude" && rule.ratio !== 0) ||
      (rule.mode === "ratio" && rule.ratio === 0)
    ) {
      throw new SplitError("A category rule has an invalid ratio.");
    }
  }

  const excluded = new Set(
    rules
      .filter((rule) => rule.mode === "exclude")
      .map((rule) => rule.memberId),
  );
  const fixedRatios = rules.filter((rule) => rule.mode === "ratio");
  const ratioByMember = new Map(
    fixedRatios.map((rule) => [rule.memberId, BigInt(rule.ratio)]),
  );

  const categoryWeights = input.members.map(({ id }) => {
    const defaultWeight =
      fixedRatios.length === 0
        ? base.find((weight) => weight.memberId === id)!.value
        : (ratioByMember.get(id) ?? 0n);
    return {
      memberId: id,
      value: excluded.has(id) ? 0n : defaultWeight,
    };
  });
  return requireWeights(categoryWeights, `Category ${item.categoryId}`);
}

function addShares(
  target: Record<string, bigint>,
  source: ReadonlyMap<string, bigint>,
) {
  for (const [memberId, amount] of source) {
    target[memberId] = target[memberId]! + amount;
  }
}

export function splitBill(input: SplitBillInput): SplitBillResult {
  const memberIds = input.members.map((member) => member.id);
  if (memberIds.length === 0 || new Set(memberIds).size !== memberIds.length) {
    throw new SplitError("A split requires unique group members.");
  }
  if (!memberIds.includes(input.payerId)) {
    throw new SplitError("The payer must be a group member.");
  }
  if (input.items.length === 0) {
    throw new SplitError("A split requires at least one bill item.");
  }

  const shares = Object.fromEntries(
    memberIds.map((memberId) => [memberId, 0n]),
  ) as Record<string, bigint>;
  const itemShares: Record<string, Record<string, bigint>> = {};
  const itemSubtotals = Object.fromEntries(
    memberIds.map((memberId) => [memberId, 0n]),
  ) as Record<string, bigint>;

  for (const item of input.items) {
    if (item.amountPaise < 0n) {
      throw new SplitError("Bill items cannot have negative amounts.");
    }
    const allocations = allocateLargestRemainder(
      item.amountPaise,
      weightsForCategory(input, item),
      input.payerId,
    );
    itemShares[item.id] = Object.fromEntries(
      memberIds.map((memberId) => [memberId, allocations.get(memberId) ?? 0n]),
    );
    addShares(shares, allocations);
    addShares(itemSubtotals, allocations);
  }

  const chargeShares: Record<string, bigint>[] = [];
  for (const charge of input.charges) {
    const absoluteAmount =
      charge.amountPaise < 0n ? -charge.amountPaise : charge.amountPaise;
    if (absoluteAmount === 0n) {
      chargeShares.push(
        Object.fromEntries(memberIds.map((memberId) => [memberId, 0n])),
      );
      continue;
    }
    const allocations = allocateLargestRemainder(
      absoluteAmount,
      memberIds.map((memberId) => ({
        memberId,
        value: itemSubtotals[memberId]!,
      })),
      input.payerId,
    );
    const sign = charge.amountPaise < 0n ? -1n : 1n;
    const signedAllocations = new Map(
      [...allocations].map(([memberId, amount]) => [memberId, amount * sign]),
    );
    addShares(shares, signedAllocations);
    chargeShares.push(
      Object.fromEntries(
        memberIds.map((memberId) => [
          memberId,
          signedAllocations.get(memberId) ?? 0n,
        ]),
      ),
    );
  }

  for (const memberId of memberIds) {
    if (shares[memberId]! < 0n) {
      throw new SplitError("Charges would make a member's share negative.");
    }
  }

  const totalPaise =
    input.items.reduce((sum, item) => sum + item.amountPaise, 0n) +
    input.charges.reduce((sum, charge) => sum + charge.amountPaise, 0n);
  const allocatedTotal = Object.values(shares).reduce(
    (sum, amount) => sum + amount,
    0n,
  );
  /* v8 ignore next 3 -- invariant: largest-remainder allocation is exact */
  if (allocatedTotal !== totalPaise) {
    throw new SplitError("Member shares do not equal the bill total.");
  }

  return { shares, itemShares, chargeShares, totalPaise };
}
