import { z } from "zod";

export const groupTypeSchema = z.enum(["flat", "trip", "friends"]);
export const groupSplitModeSchema = z.enum([
  "equal",
  "by_item",
  "by_shares",
  "by_percentage",
]);

export const createGroupSchema = z
  .object({
    clientId: z.string().uuid(),
    name: z.string().trim().min(1).max(80),
    type: groupTypeSchema,
  })
  .strict();

export const joinGroupSchema = z
  .object({ token: z.string().min(1).max(2048) })
  .strict();

const memberWeightsSchema = z.record(
  z.string().min(1),
  z.number().int().min(0).max(1_000_000_000),
);

export const groupSplitSchema = z
  .object({
    billId: z.string().min(1),
    mode: groupSplitModeSchema,
    shares: memberWeightsSchema.optional(),
    percentages: memberWeightsSchema.optional(),
    itemAssignments: z
      .array(
        z
          .object({
            itemId: z.string().min(1),
            memberIds: z.array(z.string().min(1)).min(1),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();

export const groupSplitRuleSchema = z
  .object({
    categoryId: z.string().min(1),
    memberId: z.string().min(1),
    mode: z.enum(["exclude", "ratio"]),
    ratio: z.number().int().min(0).max(1_000_000_000),
  })
  .strict()
  .refine(
    (rule) =>
      (rule.mode === "exclude" && rule.ratio === 0) ||
      (rule.mode === "ratio" && rule.ratio > 0),
    "Excluded rules must have a zero ratio; ratio rules must be positive.",
  );

export const saveGroupRulesSchema = z
  .object({ rules: z.array(groupSplitRuleSchema).max(500) })
  .strict()
  .superRefine(({ rules }, context) => {
    const seen = new Set<string>();
    for (const [index, rule] of rules.entries()) {
      const key = `${rule.categoryId}\u0000${rule.memberId}`;
      if (seen.has(key)) {
        context.addIssue({
          code: "custom",
          message: "A member can have only one rule per category.",
          path: ["rules", index],
        });
      }
      seen.add(key);
    }
  });

export const createSettlementSchema = z
  .object({
    clientId: z.string().uuid(),
    toUserId: z.string().min(1),
    amountPaise: z
      .string()
      .regex(/^[1-9]\d{0,18}$/)
      .refine((value) => BigInt(value) <= 9223372036854775807n),
  })
  .strict();

export const upiVpaSchema = z
  .string()
  .trim()
  .max(255)
  .regex(/^[A-Za-z0-9._-]{2,128}@[A-Za-z0-9.-]{2,64}$/);
