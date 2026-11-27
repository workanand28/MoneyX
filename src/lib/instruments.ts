import { z } from "zod";
import rateData from "../../data/rates.json";

const instrumentRateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(["fd", "rd", "t_bill", "bond", "savings_account"]),
  provider: z.string().min(1),
  minTenureDays: z.number().int().min(0),
  maxTenureDays: z.number().int().min(1),
  rateBps: z.number().int().min(0).nullable(),
  minAmountPaise: z.string().regex(/^\d+$/),
  multiplePaise: z
    .string()
    .regex(/^\d+$/)
    .refine((value) => BigInt(value) > 0n),
  compounding: z.enum(["simple", "quarterly", "discount", "monthly"]),
  liquidity: z.enum(["high", "medium", "low"]),
  risk: z.enum(["low", "moderate", "high"]),
  asOf: z.iso.date(),
  asOfPrecision: z.enum(["day", "month"]).default("day"),
  sourceUrl: z.string().url(),
});

export const instrumentRatesSchema = z.array(instrumentRateSchema);
const parsedRates = instrumentRatesSchema.parse(rateData.rates);

export type InstrumentRate = Omit<
  z.infer<typeof instrumentRateSchema>,
  "minAmountPaise" | "multiplePaise"
> & {
  minAmountPaise: bigint;
  multiplePaise: bigint;
};

export const instrumentRates: InstrumentRate[] = parsedRates.map((rate) => ({
  ...rate,
  minAmountPaise: BigInt(rate.minAmountPaise),
  multiplePaise: BigInt(rate.multiplePaise),
}));

const DAYS_PER_YEAR = 365n;
const BASIS_POINTS = 10_000n;
const QUARTERLY_BASIS_POINTS = 40_000n;
const MONTHLY_BASIS_POINTS = 120_000n;
const MONTH_DAYS = 30;

function assertNonNegativeAmounts(...amounts: bigint[]) {
  if (amounts.some((amount) => amount < 0n)) {
    throw new RangeError("Investment amounts cannot be negative.");
  }
}

function simpleInterestPaise(
  principalPaise: bigint,
  rateBps: number,
  days: number,
): bigint {
  assertNonNegativeAmounts(principalPaise);
  if (!Number.isSafeInteger(rateBps) || rateBps < 0) {
    throw new RangeError("Annual rate must be non-negative basis points.");
  }
  if (!Number.isSafeInteger(days) || days < 0) {
    throw new RangeError("Tenure must be a non-negative number of days.");
  }
  return (
    (principalPaise * BigInt(rateBps) * BigInt(days)) /
    (BASIS_POINTS * DAYS_PER_YEAR)
  );
}

function compoundQuarterly(
  principalPaise: bigint,
  rateBps: number,
  quarters: number,
): bigint {
  assertNonNegativeAmounts(principalPaise);
  if (!Number.isSafeInteger(rateBps) || rateBps < 0) {
    throw new RangeError("Annual rate must be non-negative basis points.");
  }
  let balancePaise = principalPaise;
  for (let quarter = 0; quarter < quarters; quarter += 1) {
    balancePaise =
      (balancePaise * (QUARTERLY_BASIS_POINTS + BigInt(rateBps))) /
      QUARTERLY_BASIS_POINTS;
  }
  return balancePaise;
}

function quarterlyInterestPaise(
  principalPaise: bigint,
  rateBps: number,
  days: number,
): bigint {
  assertNonNegativeAmounts(principalPaise);
  if (!Number.isSafeInteger(days) || days < 0) {
    throw new RangeError("Tenure must be a non-negative number of days.");
  }
  const completedQuarters = Number((BigInt(days) * 4n) / DAYS_PER_YEAR);
  const elapsedDays = Number((BigInt(completedQuarters) * DAYS_PER_YEAR) / 4n);
  let balancePaise = compoundQuarterly(
    principalPaise,
    rateBps,
    completedQuarters,
  );
  if (elapsedDays < days) {
    balancePaise += simpleInterestPaise(
      balancePaise,
      rateBps,
      days - elapsedDays,
    );
  }
  return balancePaise - principalPaise;
}

export function calculateFdInterestPaise(
  principalPaise: bigint,
  rateBps: number,
  days: number,
): bigint {
  return days < 183
    ? simpleInterestPaise(principalPaise, rateBps, days)
    : quarterlyInterestPaise(principalPaise, rateBps, days);
}

export function calculateRdInterestPaise(
  monthlyInstallmentPaise: bigint,
  months: number,
  rateBps: number,
): bigint {
  assertNonNegativeAmounts(monthlyInstallmentPaise);
  if (!Number.isSafeInteger(months) || months < 0) {
    throw new RangeError(
      "RD duration must be a non-negative number of months.",
    );
  }
  let interestPaise = 0n;
  for (let installment = 0; installment < months; installment += 1) {
    const remainingMonths = months - installment;
    const balancePaise = compoundQuarterly(
      monthlyInstallmentPaise,
      rateBps,
      Math.floor(remainingMonths / 3),
    );
    const remainingDays = (remainingMonths % 3) * MONTH_DAYS;
    interestPaise +=
      balancePaise -
      monthlyInstallmentPaise +
      (remainingDays > 0
        ? simpleInterestPaise(balancePaise, rateBps, remainingDays)
        : 0n);
  }
  return interestPaise;
}

export function calculateTbillInterestPaise(
  faceValuePaise: bigint,
  rateBps: number,
  days: number,
): bigint {
  assertNonNegativeAmounts(faceValuePaise);
  if (!Number.isSafeInteger(rateBps) || rateBps < 0) {
    throw new RangeError("Annual rate must be non-negative basis points.");
  }
  if (!Number.isSafeInteger(days) || days < 0) {
    throw new RangeError("Tenure must be a non-negative number of days.");
  }

  const discountBasis = BigInt(rateBps) * BigInt(days);
  const annualYieldBasis = DAYS_PER_YEAR * BASIS_POINTS;
  const purchasePricePaise =
    (faceValuePaise * annualYieldBasis) / (annualYieldBasis + discountBasis);
  return faceValuePaise - purchasePricePaise;
}

export function calculateSavingsAccountInterestPaise(
  initialBalancePaise: bigint,
  monthlyDepositPaise: bigint,
  months: number,
  rateBps: number,
): bigint {
  assertNonNegativeAmounts(initialBalancePaise, monthlyDepositPaise);
  if (!Number.isSafeInteger(months) || months < 0) {
    throw new RangeError(
      "Savings account duration must be a non-negative number of months.",
    );
  }
  if (!Number.isSafeInteger(rateBps) || rateBps < 0) {
    throw new RangeError("Annual rate must be non-negative basis points.");
  }

  let balancePaise = initialBalancePaise;
  for (let month = 0; month < months; month += 1) {
    balancePaise += monthlyDepositPaise;
    balancePaise =
      (balancePaise * (MONTHLY_BASIS_POINTS + BigInt(rateBps))) /
      MONTHLY_BASIS_POINTS;
  }
  return (
    balancePaise - initialBalancePaise - monthlyDepositPaise * BigInt(months)
  );
}

export type FdLadderResult = {
  eligible: boolean;
  reason: string;
  investedPaise: bigint;
  interestPaise: bigint | null;
  maturityDays: number;
  asOf: string;
  asOfPrecision: "day" | "month";
  sourceUrl: string;
  installments: {
    amountPaise: bigint;
    tenureDays: number;
    rateBps: number;
    interestPaise: bigint;
  }[];
};

export function buildFdLadder(input: {
  monthlySavingPaise: bigint;
  months: number;
  goalDays: number;
  rates?: readonly InstrumentRate[];
}): FdLadderResult {
  assertNonNegativeAmounts(input.monthlySavingPaise);
  if (!Number.isSafeInteger(input.months) || input.months < 1) {
    throw new RangeError("FD ladder duration must be at least one month.");
  }
  if (!Number.isSafeInteger(input.goalDays) || input.goalDays < 0) {
    throw new RangeError("FD ladder goal date must be valid.");
  }

  const rates = (input.rates ?? instrumentRates).filter(
    (rate) => rate.type === "fd",
  );
  if (input.monthlySavingPaise === 0n) {
    return {
      eligible: false,
      reason: "There is no monthly saving to place in the ladder.",
      investedPaise: 0n,
      interestPaise: null,
      maturityDays: input.goalDays,
      asOf: rates[0]?.asOf ?? new Date(0).toISOString().slice(0, 10),
      asOfPrecision: rates[0]?.asOfPrecision ?? "day",
      sourceUrl: rates[0]?.sourceUrl ?? "https://www.rbi.org.in/",
      installments: [],
    };
  }

  const installments: FdLadderResult["installments"] = [];
  let failureReason: string | null = null;
  if (input.goalDays === 0) {
    failureReason = "There is no time remaining before the goal date.";
  }
  const shortestTenureDays = Math.min(
    ...rates.map(({ minTenureDays }) => minTenureDays),
  );
  for (let index = 0; index < input.months; index += 1) {
    if (failureReason) break;
    // Every FD matures on the goal date itself.
    const tenureDays = input.goalDays - index * MONTH_DAYS;
    // Too close to the goal for any FD; that month's saving stays liquid.
    if (index > 0 && tenureDays < shortestTenureDays) break;
    const rate = rates.find(
      (candidate) =>
        tenureDays >= candidate.minTenureDays &&
        tenureDays <= candidate.maxTenureDays,
    );
    if (!rate) {
      failureReason = `No listed FD rate covers a ${tenureDays}-day deposit.`;
      break;
    }
    if (input.monthlySavingPaise < rate.minAmountPaise) {
      failureReason = `Each monthly FD needs at least ${formatPaiseText(rate.minAmountPaise)}; your monthly saving is ${formatPaiseText(input.monthlySavingPaise)}.`;
      break;
    }
    if (rate.rateBps === null) {
      failureReason = `The rate for ${rate.name} is unavailable.`;
      break;
    }
    const amountPaise =
      (input.monthlySavingPaise / rate.multiplePaise) * rate.multiplePaise;
    if (amountPaise < rate.minAmountPaise) {
      failureReason = `Each monthly FD needs at least ${formatPaiseText(rate.minAmountPaise)}.`;
      break;
    }
    installments.push({
      amountPaise,
      tenureDays,
      rateBps: rate.rateBps,
      interestPaise: calculateFdInterestPaise(
        amountPaise,
        rate.rateBps,
        tenureDays,
      ),
    });
  }

  const firstRate = rates[0];
  const oldestRate = rates.reduce<InstrumentRate | undefined>(
    (oldest, rate) => (oldest && oldest.asOf <= rate.asOf ? oldest : rate),
    undefined,
  );
  const eligible = failureReason === null;
  return {
    eligible,
    reason:
      failureReason ??
      `Each monthly saving is placed in an FD that matures by the goal date.`,
    investedPaise: installments.reduce(
      (total, installment) => total + installment.amountPaise,
      0n,
    ),
    interestPaise: eligible
      ? installments.reduce(
          (total, installment) => total + installment.interestPaise,
          0n,
        )
      : null,
    maturityDays: input.goalDays,
    asOf: oldestRate?.asOf ?? new Date(0).toISOString().slice(0, 10),
    asOfPrecision: oldestRate?.asOfPrecision ?? "day",
    sourceUrl: firstRate?.sourceUrl ?? "https://www.rbi.org.in/",
    installments,
  };
}

export type InstrumentRecommendation = {
  id: string;
  name: string;
  type: "fd" | "rd" | "t_bill" | "bond" | "savings_account";
  provider: string;
  eligible: boolean;
  reason: string;
  investedPaise: bigint;
  expectedInterestPaise: bigint | null;
  maturityDays: number | null;
  risk: InstrumentRate["risk"];
  liquidity: InstrumentRate["liquidity"];
  asOf: string;
  asOfPrecision: InstrumentRate["asOfPrecision"];
  sourceUrl: string;
  rank: number | null;
};

function formatPaiseText(paise: bigint): string {
  const rupees = paise / 100n;
  return `₹${rupees.toLocaleString("en-IN")}`;
}

function latestInvestableAmount(input: {
  goalDays: number;
  maturityDays: number;
  alreadySavedPaise: bigint;
  monthlySavingPaise: bigint;
  targetRemainingPaise: bigint;
}): bigint {
  const daysUntilLatestInvestment = input.goalDays - input.maturityDays;
  const contributionsBeforePurchase =
    daysUntilLatestInvestment < 0
      ? 0
      : Math.floor(daysUntilLatestInvestment / MONTH_DAYS) + 1;
  const accumulated =
    input.alreadySavedPaise +
    input.monthlySavingPaise * BigInt(contributionsBeforePurchase);
  return accumulated < input.targetRemainingPaise
    ? accumulated
    : input.targetRemainingPaise;
}

export function matchInstruments(input: {
  goalDate: Date;
  targetPaise: bigint;
  alreadySavedPaise: bigint;
  monthlySavingPaise: bigint;
  monthsUntilGoal?: number;
  now?: Date;
  rates?: readonly InstrumentRate[];
}): InstrumentRecommendation[] {
  assertNonNegativeAmounts(
    input.targetPaise,
    input.alreadySavedPaise,
    input.monthlySavingPaise,
  );
  const now = input.now ?? new Date();
  if (
    !Number.isFinite(input.goalDate.getTime()) ||
    !Number.isFinite(now.getTime())
  ) {
    throw new RangeError("Goal and reference dates must be valid.");
  }
  if (
    input.monthsUntilGoal !== undefined &&
    (!Number.isSafeInteger(input.monthsUntilGoal) || input.monthsUntilGoal < 1)
  ) {
    throw new RangeError("Goal duration must be at least one month.");
  }
  const goalDays = Math.max(
    0,
    Math.ceil((input.goalDate.getTime() - now.getTime()) / 86_400_000),
  );
  const remainingPaise =
    input.targetPaise > input.alreadySavedPaise
      ? input.targetPaise - input.alreadySavedPaise
      : 0n;
  const rates = input.rates ?? instrumentRates;
  const recommendations: InstrumentRecommendation[] = [];

  const fdRates = rates.filter(({ type }) => type === "fd");
  if (fdRates.length) {
    const months =
      input.monthsUntilGoal ?? Math.max(1, Math.ceil(goalDays / MONTH_DAYS));
    const ladder = buildFdLadder({
      monthlySavingPaise: input.monthlySavingPaise,
      months,
      goalDays,
      rates: fdRates,
    });
    const firstFd = fdRates[0]!;
    recommendations.push({
      id: "sbi-fd-ladder",
      name: `${firstFd.provider} FD ladder`,
      type: "fd",
      provider: firstFd.provider,
      eligible: ladder.eligible,
      reason: ladder.reason,
      investedPaise: ladder.investedPaise,
      expectedInterestPaise: ladder.interestPaise,
      maturityDays: ladder.eligible ? ladder.maturityDays : null,
      risk: firstFd.risk,
      liquidity: firstFd.liquidity,
      asOf: ladder.asOf,
      asOfPrecision: ladder.asOfPrecision,
      sourceUrl: ladder.sourceUrl,
      rank: null,
    });
  }

  for (const rate of rates.filter(({ type }) => type !== "fd")) {
    const reasons: string[] = [];
    const isRecurringDeposit = rate.type === "rd";
    const termDays =
      rate.type === "savings_account"
        ? goalDays
        : Math.min(goalDays, rate.maxTenureDays);
    if (termDays < rate.minTenureDays) {
      reasons.push(
        `Needs at least ${rate.minTenureDays} days; the goal is in ${goalDays} days.`,
      );
    }

    const months = Math.floor(termDays / MONTH_DAYS);
    const investablePaise = isRecurringDeposit
      ? (input.monthlySavingPaise / rate.multiplePaise) * rate.multiplePaise
      : latestInvestableAmount({
          goalDays,
          maturityDays: termDays,
          alreadySavedPaise: input.alreadySavedPaise,
          monthlySavingPaise: input.monthlySavingPaise,
          targetRemainingPaise: remainingPaise,
        });

    if (rate.type === "rd") {
      if (investablePaise < rate.minAmountPaise) {
        reasons.push(
          `Needs a monthly installment of ${formatPaiseText(rate.minAmountPaise)}; you can save ${formatPaiseText(investablePaise)} per month.`,
        );
      }
    } else if (investablePaise < rate.minAmountPaise) {
      const availableAtLatestDate = latestInvestableAmount({
        goalDays,
        maturityDays: termDays,
        alreadySavedPaise: input.alreadySavedPaise,
        monthlySavingPaise: input.monthlySavingPaise,
        targetRemainingPaise: remainingPaise,
      });
      reasons.push(
        `Needs ${formatPaiseText(rate.minAmountPaise)}; you'll have ${formatPaiseText(availableAtLatestDate)} by the latest investment date.`,
      );
    }
    let investedPaise = investablePaise;
    if (rate.type !== "rd" && rate.multiplePaise > 0n) {
      investedPaise =
        (investablePaise / rate.multiplePaise) * rate.multiplePaise;
    }
    if (rate.type !== "rd" && investedPaise < rate.minAmountPaise) {
      investedPaise = 0n;
    }

    const eligible = reasons.length === 0;
    let expectedInterestPaise: bigint | null = null;
    if (eligible && rate.rateBps !== null) {
      if (rate.type === "rd") {
        expectedInterestPaise = calculateRdInterestPaise(
          investablePaise,
          months,
          rate.rateBps,
        );
        investedPaise = investablePaise * BigInt(months);
      } else if (rate.type === "t_bill") {
        expectedInterestPaise = calculateTbillInterestPaise(
          investedPaise,
          rate.rateBps,
          termDays,
        );
      } else if (rate.type === "bond") {
        expectedInterestPaise = simpleInterestPaise(
          investedPaise,
          rate.rateBps,
          termDays,
        );
      } else if (rate.type === "savings_account") {
        expectedInterestPaise = calculateSavingsAccountInterestPaise(
          input.alreadySavedPaise,
          input.monthlySavingPaise,
          months,
          rate.rateBps,
        );
        investedPaise =
          input.alreadySavedPaise + input.monthlySavingPaise * BigInt(months);
      }
    }

    recommendations.push({
      id: rate.id,
      name: rate.name,
      type: rate.type,
      provider: rate.provider,
      eligible,
      reason: reasons.length
        ? reasons.join(" ")
        : rate.rateBps === null
          ? `It fits the goal date and minimum amount, but no current rate is available to estimate interest.`
          : rate.type === "savings_account"
            ? "It stays liquid through the goal date, and its minimum balance is reachable."
            : `The minimum is reachable; a ${termDays}-day term can mature on or before the goal date.`,
      investedPaise,
      expectedInterestPaise,
      maturityDays: eligible
        ? isRecurringDeposit
          ? termDays
          : goalDays
        : null,
      risk: rate.risk,
      liquidity: rate.liquidity,
      asOf: rate.asOf,
      asOfPrecision: rate.asOfPrecision,
      sourceUrl: rate.sourceUrl,
      rank: null,
    });
  }

  const ordered = recommendations.sort((left, right) => {
    if (left.eligible !== right.eligible) return left.eligible ? -1 : 1;
    // Unknown interest sorts last (-1 is below any real amount).
    const leftInterest = left.expectedInterestPaise ?? -1n;
    const rightInterest = right.expectedInterestPaise ?? -1n;
    if (leftInterest !== rightInterest) {
      return leftInterest > rightInterest ? -1 : 1;
    }
    return left.name.localeCompare(right.name);
  });
  let rank = 0;
  return ordered.map((recommendation) => ({
    ...recommendation,
    rank: recommendation.eligible ? ++rank : null,
  }));
}

export function findStaleRates(
  rates: readonly (Pick<InstrumentRate, "id" | "asOf"> &
    Partial<Pick<InstrumentRate, "rateBps">>)[],
  now = new Date(),
  maxAgeDays = 60,
): { id: string; ageDays: number }[] {
  if (!Number.isFinite(now.getTime())) {
    throw new RangeError("Reference date must be valid.");
  }
  if (!Number.isSafeInteger(maxAgeDays) || maxAgeDays < 0) {
    throw new RangeError("Maximum rate age must be a non-negative day count.");
  }

  return rates.flatMap(({ id, asOf, rateBps }) => {
    if (rateBps === null) return [];
    const asOfTime = new Date(`${asOf}T00:00:00.000Z`).getTime();
    if (!Number.isFinite(asOfTime)) {
      throw new RangeError(`Rate ${id} has an invalid as-of date.`);
    }
    const ageDays = Math.floor((now.getTime() - asOfTime) / 86_400_000);
    return ageDays > maxAgeDays ? [{ id, ageDays }] : [];
  });
}

export function isRateStale(
  asOf: string,
  now = new Date(),
  maxAgeDays = 60,
): boolean {
  return findStaleRates([{ id: "rate", asOf }], now, maxAgeDays).length > 0;
}
