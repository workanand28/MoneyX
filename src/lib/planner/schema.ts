import { z } from "zod";

const maxBigInt = 9_223_372_036_854_775_807n;
const paiseSchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,18})$/)
  .refine((value) => BigInt(value) <= maxBigInt);

/** ₹100 crore: far above any goal, and far below what a bigint column holds. */
export const MAX_GOAL_PAISE = 10_000_000_000n;
const goalPaiseSchema = paiseSchema.refine(
  (value) => BigInt(value) <= MAX_GOAL_PAISE,
  { message: "Keep goal amounts under ₹100 crore." },
);

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return (
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    );
  });

const targetSchedule = {
  targetMonths: z.number().int().min(1).max(600).optional(),
  targetDate: dateSchema.optional(),
};

function hasOneTargetSchedule(value: {
  targetMonths?: number;
  targetDate?: string;
}) {
  return (
    Number(value.targetMonths !== undefined) +
      Number(value.targetDate !== undefined) ===
    1
  );
}

export const goalCreateSchema = z
  .object({
    clientId: z.string().uuid(),
    name: z.string().trim().min(1).max(120),
    targetPaise: goalPaiseSchema.refine((value) => BigInt(value) > 0n),
    alreadySavedPaise: goalPaiseSchema,
    priority: z.number().int().min(1).max(100),
    ...targetSchedule,
  })
  .strict()
  .refine(hasOneTargetSchedule, {
    message: "Choose either a target date or a duration in months.",
    path: ["targetMonths"],
  });

export const goalUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    targetPaise: goalPaiseSchema
      .refine((value) => BigInt(value) > 0n)
      .optional(),
    alreadySavedPaise: goalPaiseSchema.optional(),
    priority: z.number().int().min(1).max(100).optional(),
    ...targetSchedule,
    selectedOptionId: z
      .enum(["hit-date", "hybrid", "save-80", "save-60"])
      .nullable()
      .optional(),
    // The settings the options were shown with; used with selectedOptionId.
    maxSaveRatio: z.number().finite().min(0).max(1).optional(),
    annualInterestRateBps: z.number().int().min(0).max(1_000_000).optional(),
  })
  .strict()
  .refine(
    (value) =>
      Object.keys(value).length > 0 &&
      !(value.targetMonths !== undefined && value.targetDate !== undefined),
    {
      message: "Provide at least one update and only one target schedule.",
    },
  );

export const contributionSchema = z
  .object({
    clientId: z.string().uuid(),
    amountPaise: goalPaiseSchema.refine((value) => BigInt(value) > 0n),
  })
  .strict();

export const extraIncomeCreateSchema = z
  .object({
    clientId: z.string().uuid(),
    description: z.string().trim().min(1).max(120),
    amountPaise: paiseSchema.refine((value) => BigInt(value) > 0n),
    receivedAt: dateSchema.optional(),
  })
  .strict();

export const affordCheckSchema = z
  .object({
    pricePaise: paiseSchema.refine((value) => BigInt(value) > 0n),
    maxSaveRatio: z.number().finite().min(0).max(1).default(0.6),
  })
  .strict();

export const instrumentsQuerySchema = z.object({
  maxSaveRatio: z.coerce.number().finite().min(0).max(1).default(0.6),
});

export const plannerSimulationSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    targetPaise: paiseSchema.refine((value) => BigInt(value) > 0n),
    alreadySavedPaise: paiseSchema.default("0"),
    months: z.number().int().min(1).max(600),
    maxSaveRatio: z.number().finite().min(0).max(1).default(0.6),
    annualInterestRateBps: z.number().int().min(0).max(1_000_000).default(0),
  })
  .strict();

export const plannerSimulationResponseSchema = z.object({
  goal: z.object({
    name: z.string(),
    targetPaise: paiseSchema,
    months: z.number().int().min(1).max(600),
  }),
  monthlyIncomePaise: paiseSchema,
  requiredMonthlyPaise: paiseSchema,
  feasibleFromIncome: z.boolean(),
  shortfallMonthlyPaise: paiseSchema,
  status: z.enum(["active", "done"]),
  annualInterestRateBps: z.number().int().min(0).max(1_000_000),
  options: z.array(
    z.object({
      id: z.enum(["hit-date", "hybrid", "save-80", "save-60"]),
      fromPocketPaise: paiseSchema,
      extraEarnPaise: paiseSchema,
      months: z.number().int().min(1).max(600),
    }),
  ),
});

export type GoalCreateInput = z.infer<typeof goalCreateSchema>;
export type PlannerSimulationResponse = z.infer<
  typeof plannerSimulationResponseSchema
>;
