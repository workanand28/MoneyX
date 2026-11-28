export type BillCategoryShare = {
  sharePaise: bigint;
  items: readonly {
    amountPaise: bigint;
    categoryName: string | null;
  }[];
};

export type CategorySpend = {
  categoryName: string | null;
  amountPaise: bigint;
};

export type CategoryTrim = {
  categoryName: string;
  amountPaise: bigint;
};

export function aggregateCategorySpending(
  bills: readonly BillCategoryShare[],
): CategorySpend[] {
  const totals = new Map<string | null, bigint>();

  for (const bill of bills) {
    if (bill.sharePaise < 0n) {
      throw new RangeError("Bill shares cannot be negative.");
    }

    const categoryWeights = new Map<string | null, bigint>();
    let totalItemsPaise = 0n;
    for (const item of bill.items) {
      if (item.amountPaise < 0n) {
        throw new RangeError("Bill item amounts cannot be negative.");
      }
      if (item.amountPaise === 0n) continue;
      categoryWeights.set(
        item.categoryName,
        (categoryWeights.get(item.categoryName) ?? 0n) + item.amountPaise,
      );
      totalItemsPaise += item.amountPaise;
    }
    if (totalItemsPaise === 0n) continue;

    const allocations = [...categoryWeights].map(
      ([categoryName, weightPaise]) => {
        const numerator = bill.sharePaise * weightPaise;
        return {
          categoryName,
          amountPaise: numerator / totalItemsPaise,
          remainder: numerator % totalItemsPaise,
        };
      },
    );
    const allocatedPaise = allocations.reduce(
      (total, allocation) => total + allocation.amountPaise,
      0n,
    );
    const leftoverPaise = bill.sharePaise - allocatedPaise;
    const remainderOrder = [...allocations].sort((left, right) => {
      if (left.remainder !== right.remainder) {
        return left.remainder > right.remainder ? -1 : 1;
      }
      if (left.categoryName === right.categoryName) return 0;
      if (left.categoryName === null) return 1;
      if (right.categoryName === null) return -1;
      return left.categoryName.localeCompare(right.categoryName);
    });
    for (let index = 0; BigInt(index) < leftoverPaise; index += 1) {
      const allocation = remainderOrder[index];
      if (allocation) allocation.amountPaise += 1n;
    }

    for (const allocation of allocations) {
      totals.set(
        allocation.categoryName,
        (totals.get(allocation.categoryName) ?? 0n) + allocation.amountPaise,
      );
    }
  }

  return [...totals]
    .map(([categoryName, amountPaise]) => ({ categoryName, amountPaise }))
    .sort((left, right) => {
      if (left.categoryName === right.categoryName) return 0;
      if (left.categoryName === null) return 1;
      if (right.categoryName === null) return -1;
      return left.categoryName.localeCompare(right.categoryName);
    });
}

export function suggestCategoryTrims(
  categories: readonly CategorySpend[],
  gapPaise: bigint,
): { trims: CategoryTrim[]; remainingGapPaise: bigint } {
  if (gapPaise < 0n || categories.some(({ amountPaise }) => amountPaise < 0n)) {
    throw new RangeError(
      "Category spending and savings gap cannot be negative.",
    );
  }

  const categoryTotals = new Map<string, bigint>();
  for (const category of categories) {
    if (!category.categoryName?.trim() || category.amountPaise === 0n) continue;
    const name = category.categoryName.trim();
    categoryTotals.set(
      name,
      (categoryTotals.get(name) ?? 0n) + category.amountPaise,
    );
  }

  const rankedCategories = [...categoryTotals]
    .map(([categoryName, amountPaise]) => ({ categoryName, amountPaise }))
    .sort((left, right) =>
      left.amountPaise === right.amountPaise
        ? left.categoryName.localeCompare(right.categoryName)
        : left.amountPaise > right.amountPaise
          ? -1
          : 1,
    );

  let remainingGapPaise = gapPaise;
  const trims: CategoryTrim[] = [];
  for (const category of rankedCategories) {
    if (remainingGapPaise === 0n) break;
    const amountPaise =
      category.amountPaise < remainingGapPaise
        ? category.amountPaise
        : remainingGapPaise;
    trims.push({ categoryName: category.categoryName, amountPaise });
    remainingGapPaise -= amountPaise;
  }

  return { trims, remainingGapPaise };
}
