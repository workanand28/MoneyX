import type { Prisma } from "@prisma/client";

export const billSelect = {
  id: true,
  clientId: true,
  merchant: true,
  billDate: true,
  source: true,
  totalPaise: true,
  ocrConfidence: true,
  items: {
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      qty: true,
      unitPricePaise: true,
      amountPaise: true,
      category: { select: { id: true, name: true, slug: true } },
    },
  },
  charges: { select: { id: true, kind: true, amountPaise: true } },
  split: { select: { groupId: true } },
} satisfies Prisma.BillSelect;

type SelectedBill = Prisma.BillGetPayload<{ select: typeof billSelect }>;

export function serializeBill(bill: SelectedBill) {
  return {
    id: bill.id,
    clientId: bill.clientId,
    merchant: bill.merchant,
    billDate: bill.billDate.toISOString().slice(0, 10),
    source: bill.source,
    totalPaise: bill.totalPaise.toString(),
    ocrConfidence: bill.ocrConfidence,
    items: bill.items.map((item) => ({
      ...item,
      unitPricePaise: item.unitPricePaise.toString(),
      amountPaise: item.amountPaise.toString(),
    })),
    charges: bill.charges.map((charge) => ({
      ...charge,
      amountPaise: charge.amountPaise.toString(),
    })),
    splitGroupId: bill.split?.groupId ?? null,
  };
}

export type SerializedBill = ReturnType<typeof serializeBill>;
