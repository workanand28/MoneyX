import { z } from "zod";
import { BILL_TOTAL_TOLERANCE_PAISE } from "../ocr/validate";

const maxBigInt = 9223372036854775807n;
const minBigInt = -9223372036854775808n;
const paisePattern = /^-?(?:0|[1-9]\d*)$/;

function parsePaise(value: string): bigint | null {
  if (!paisePattern.test(value)) return null;
  const amount = BigInt(value);
  return amount >= minBigInt && amount <= maxBigInt ? amount : null;
}

function sumPaise(values: readonly (bigint | null)[]): bigint | null {
  return values.reduce<bigint | null>((sum, value) => {
    if (sum === null || value === null) return null;
    return sum + value;
  }, 0n);
}

const signedPaiseSchema = z
  .string()
  .regex(paisePattern)
  .refine((value) => parsePaise(value) !== null);
const nonNegativePaiseSchema = signedPaiseSchema.refine((value) => {
  const amount = parsePaise(value);
  return amount !== null && amount >= 0n;
});

const billDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return (
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    );
  });

const billChargeSchema = z.object({
  kind: z.enum([
    "cgst",
    "sgst",
    "igst",
    "tax",
    "service_charge",
    "other",
    "discount",
    "round_off",
  ]),
  amountPaise: signedPaiseSchema,
});

const billFields = {
  merchant: z.string().trim().min(1).max(200),
  billDate: billDateSchema,
  totalPaise: nonNegativePaiseSchema,
  items: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        qty: z.number().int().positive().max(2147483647),
        unitPricePaise: nonNegativePaiseSchema,
        amountPaise: nonNegativePaiseSchema,
        categoryId: z.string().min(1).nullable(),
      }),
    )
    .min(1)
    .max(500),
  charges: z.array(billChargeSchema).max(100),
};

type BillAmounts = {
  totalPaise: string;
  items: readonly { amountPaise: string }[];
  charges: readonly { amountPaise: string }[];
};

function checkBillTotal(
  bill: BillAmounts,
  context: {
    addIssue: (issue: {
      code: "custom";
      message: string;
      path: string[];
    }) => void;
  },
) {
  const total = parsePaise(bill.totalPaise);
  const itemsTotal = sumPaise(
    bill.items.map(({ amountPaise }) => parsePaise(amountPaise)),
  );
  const chargesTotal = sumPaise(
    bill.charges.map(({ amountPaise }) => parsePaise(amountPaise)),
  );
  if (total === null || itemsTotal === null || chargesTotal === null) return;

  const difference = total - itemsTotal - chargesTotal;
  const absoluteDifference = difference < 0n ? -difference : difference;
  if (absoluteDifference > BILL_TOTAL_TOLERANCE_PAISE) {
    context.addIssue({
      code: "custom",
      message: "Items and charges must match the bill total within ₹1",
      path: ["totalPaise"],
    });
  }
}

export const billSaveSchema = z
  .object({
    clientId: z.string().uuid(),
    source: z.enum(["photo", "manual"]),
    // null when nothing was read from a photo.
    ocrConfidence: z.number().finite().min(0).max(100).nullable(),
    ...billFields,
    confirmDuplicate: z.boolean().optional(),
  })
  .strict()
  .superRefine(checkBillTotal);

export const billUpdateSchema = z
  .object({
    ...billFields,
    clientId: z.string().uuid().optional(),
    updatedAt: z.string().datetime().optional(),
  })
  .partial()
  .strict()
  .superRefine((bill, context) => {
    const { totalPaise, items, charges } = bill;
    if (Object.keys(bill).length === 0) {
      context.addIssue({
        code: "custom",
        message: "Provide at least one change.",
      });
    }
    if (totalPaise !== undefined && items && charges) {
      checkBillTotal({ totalPaise, items, charges }, context);
    } else if (totalPaise !== undefined || items || charges) {
      context.addIssue({
        code: "custom",
        message: "Send items, charges and total together.",
        path: ["totalPaise"],
      });
    }
  });

export type BillUpdateInput = z.infer<typeof billUpdateSchema>;

export const billListQuerySchema = z.object({
  cycle: z
    .string()
    .regex(/^\d{4}-(?:0[1-9]|1[0-2])$/)
    .optional(),
  category: z.string().min(1).max(100).optional(),
  cursor: z.string().min(1).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const savedBillResponseSchema = z.object({
  data: z.object({ id: z.string().min(1) }),
});

export const clientIdConflictResponseSchema = z.object({
  error: z.object({
    code: z.literal("CLIENT_ID_CONFLICT"),
    message: z.string(),
  }),
  data: z.object({ id: z.string().min(1) }),
});

export const duplicateBillResponseSchema = z.object({
  error: z.object({
    code: z.literal("DUPLICATE_BILL"),
    message: z.string(),
    match: z.object({
      id: z.string().min(1),
      merchant: z.string(),
      billDate: billDateSchema,
      totalPaise: nonNegativePaiseSchema,
    }),
  }),
});

export const billApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});

export const categorizationPreferenceSchema = z
  .object({
    merchant: z.string().trim().max(200).optional(),
    itemName: z.string().trim().min(1).max(200),
    categoryId: z.string().min(1).nullable(),
  })
  .strict();

export const categorizationPreferenceResponseSchema = z.object({
  data: z.object({ saved: z.literal(true) }),
});

export type BillSaveInput = z.infer<typeof billSaveSchema>;
