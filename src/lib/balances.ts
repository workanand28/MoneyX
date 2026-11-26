export type BalanceMember = { id: string };
export type BalanceShare = { userId: string; sharePaise: bigint };
export type BalanceSplit = {
  payerId: string;
  totalPaise: bigint;
  shares: readonly BalanceShare[];
};
export type ConfirmedSettlement = {
  fromUserId: string;
  toUserId: string;
  amountPaise: bigint;
};
export type BalanceTransfer = {
  fromUserId: string;
  toUserId: string;
  amountPaise: bigint;
};
export type GroupBalances = {
  netPaise: Record<string, bigint>;
  transfers: BalanceTransfer[];
};

export function collectBalanceMemberIds(input: {
  members: readonly BalanceMember[];
  splits: readonly BalanceSplit[];
  settlements?: readonly ConfirmedSettlement[];
}): BalanceMember[] {
  const memberIds = new Set(input.members.map(({ id }) => id));
  for (const split of input.splits) {
    memberIds.add(split.payerId);
    for (const share of split.shares) memberIds.add(share.userId);
  }
  for (const settlement of input.settlements ?? []) {
    memberIds.add(settlement.fromUserId);
    memberIds.add(settlement.toUserId);
  }
  return [...memberIds].map((id) => ({ id }));
}

export function calculateGroupBalances(
  members: readonly BalanceMember[],
  splits: readonly BalanceSplit[],
  settlements: readonly ConfirmedSettlement[] = [],
): GroupBalances {
  const memberIds = members.map(({ id }) => id);
  if (memberIds.length === 0 || new Set(memberIds).size !== memberIds.length) {
    throw new Error("Balances require unique group members.");
  }
  const memberSet = new Set(memberIds);
  const netPaise = Object.fromEntries(
    memberIds.map((id) => [id, 0n]),
  ) as Record<string, bigint>;

  for (const split of splits) {
    if (!memberSet.has(split.payerId) || split.totalPaise < 0n) {
      throw new Error("A split has an invalid payer or total.");
    }
    let splitTotal = 0n;
    for (const share of split.shares) {
      if (!memberSet.has(share.userId) || share.sharePaise < 0n) {
        throw new Error("A split has an invalid member share.");
      }
      netPaise[share.userId] = netPaise[share.userId]! - share.sharePaise;
      splitTotal += share.sharePaise;
    }
    if (splitTotal !== split.totalPaise) {
      throw new Error("A split's shares do not equal its bill total.");
    }
    netPaise[split.payerId] = netPaise[split.payerId]! + split.totalPaise;
  }

  for (const settlement of settlements) {
    if (
      !memberSet.has(settlement.fromUserId) ||
      !memberSet.has(settlement.toUserId) ||
      settlement.fromUserId === settlement.toUserId ||
      settlement.amountPaise <= 0n
    ) {
      throw new Error("A settlement has invalid members or amount.");
    }
    netPaise[settlement.fromUserId] =
      netPaise[settlement.fromUserId]! + settlement.amountPaise;
    netPaise[settlement.toUserId] =
      netPaise[settlement.toUserId]! - settlement.amountPaise;
  }

  const totalNet = Object.values(netPaise).reduce(
    (total, amount) => total + amount,
    0n,
  );
  // Cannot happen after the checks above; kept because wrong money is worse.
  /* v8 ignore next 3 */
  if (totalNet !== 0n) {
    throw new Error("Group balances do not net to zero.");
  }

  const debtors = memberIds
    .filter((id) => netPaise[id]! < 0n)
    .map((id) => ({ id, amount: -netPaise[id]! }))
    .sort((left, right) =>
      left.amount === right.amount
        ? left.id.localeCompare(right.id)
        : left.amount > right.amount
          ? -1
          : 1,
    );
  const creditors = memberIds
    .filter((id) => netPaise[id]! > 0n)
    .map((id) => ({ id, amount: netPaise[id]! }))
    .sort((left, right) =>
      left.amount === right.amount
        ? left.id.localeCompare(right.id)
        : left.amount > right.amount
          ? -1
          : 1,
    );
  const transfers: BalanceTransfer[] = [];

  let debtorIndex = 0;
  let creditorIndex = 0;
  while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
    const debtor = debtors[debtorIndex]!;
    const creditor = creditors[creditorIndex]!;
    const amountPaise =
      debtor.amount < creditor.amount ? debtor.amount : creditor.amount;
    transfers.push({
      fromUserId: debtor.id,
      toUserId: creditor.id,
      amountPaise,
    });
    debtor.amount -= amountPaise;
    creditor.amount -= amountPaise;
    if (debtor.amount === 0n) debtorIndex += 1;
    if (creditor.amount === 0n) creditorIndex += 1;
  }

  return { netPaise, transfers };
}
