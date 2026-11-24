export const BILL_TOTAL_TOLERANCE_PAISE = 100n;

export type BillTotalsValidationInput = {
  items: readonly { amountPaise: bigint | null }[];
  charges: readonly { amountPaise: bigint }[];
  totalPaise: bigint | null;
  ocrConfidence: number;
};

export type BillTotalsValidation = {
  calculatedTotalPaise: bigint | null;
  differencePaise: bigint | null;
  isBalanced: boolean;
  confidenceScore: number;
};

export function validateBillTotals(
  draft: BillTotalsValidationInput,
): BillTotalsValidation {
  const confidenceScore = Number.isFinite(draft.ocrConfidence)
    ? Math.max(0, Math.min(100, Math.round(draft.ocrConfidence)))
    : 0;
  const itemsTotalPaise = draft.items.reduce<bigint | null>((total, item) => {
    if (total === null || item.amountPaise === null) return null;
    return total + item.amountPaise;
  }, 0n);
  const calculatedTotalPaise =
    itemsTotalPaise === null
      ? null
      : itemsTotalPaise +
        draft.charges.reduce((total, charge) => total + charge.amountPaise, 0n);
  const differencePaise =
    calculatedTotalPaise === null || draft.totalPaise === null
      ? null
      : draft.totalPaise - calculatedTotalPaise;

  return {
    calculatedTotalPaise,
    differencePaise,
    isBalanced:
      differencePaise !== null &&
      (differencePaise < 0n ? -differencePaise : differencePaise) <=
        BILL_TOTAL_TOLERANCE_PAISE,
    confidenceScore,
  };
}
