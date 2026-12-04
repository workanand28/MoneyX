"use client";

import { Amount } from "@/components/amount";
import { randomId } from "@/lib/random-id";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import {
  Bike,
  Gamepad2,
  GraduationCap,
  Laptop,
  Plane,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { formatRupees, parseRupees } from "@/lib/money";
import { getGoalMonthsRemaining, type SavingsAllocation } from "@/lib/planner";
import { isRateStale } from "@/lib/instruments";
import {
  allocateGoals,
  calculateGoalDelays,
  goalMonthsRemaining,
  monthlySavingForGoal,
  recommendInstruments,
  type PlannableGoal,
} from "@/lib/planner/portfolio";
import { suggestCategoryTrims } from "@/lib/planner/spending";
import { overTargetMessage } from "@/lib/planner/contributions";
import { suggestSavingsTips } from "@/lib/planner/tips";
import {
  enqueueContribution,
  registerBackgroundSync,
  watchPendingChanges,
} from "@/lib/bill-photo-db";
import {
  hiddenTipKey,
  parseHiddenTips,
  readHiddenTips,
  subscribeHiddenTips,
  writeHiddenTips,
} from "@/lib/hidden-tips";
import { refreshSessionToken } from "@/lib/session-token";
import {
  plannerSimulationResponseSchema,
  type PlannerSimulationResponse,
} from "@/lib/planner/schema";
import { EmptyState } from "./empty-state";
import { GoalCelebration } from "./goal-celebration";
import { SavingsTips } from "./savings-tips";

type GoalView = {
  id: string;
  name: string;
  targetPaise: string;
  targetDate: string | null;
  targetMonths: number | null;
  priority: number;
  alreadySavedPaise: string;
  selectedOptionId: string | null;
  plannedMonthlyPaise: string | null;
  plannedPocketPaise: string | null;
  plannedExtraPaise: string | null;
  plannedMonths: number | null;
  monthlyStatus: "done" | "on_track" | "behind";
  behindByPaise: string;
  completedCycles: number;
  recentSavings: { id: string; amountPaise: string; contributedAt: string }[];
};

type IncomeView = {
  id: string;
  description: string;
  amountPaise: string;
  receivedAt: string;
};

type CategorySpendView = {
  categoryName: string | null;
  amountPaise: string;
};

type HabitView = {
  name: string;
  times: number;
  totalPaise: string;
};

type SavingsOption = {
  id: "hit-date" | "hybrid" | "save-80" | "save-60";
  fromPocketPaise: string;
  extraEarnPaise: string;
  months: number;
};

type PlanView = PlannerSimulationResponse;

type GoalForm = {
  name: string;
  targetAmount: string;
  savedAmount: string;
  priority: string;
  schedule: "months" | "date";
  months: string;
  targetDate: string;
};

const emptyGoalForm: GoalForm = {
  name: "",
  targetAmount: "",
  savedAmount: "0",
  priority: "1",
  schedule: "months",
  months: "6",
  targetDate: "",
};

/** Common goals, to start one in a tap: they fill the name and a deadline. */
const goalTemplates = [
  { name: "New phone", Icon: Smartphone, months: 6 },
  { name: "Laptop", Icon: Laptop, months: 12 },
  { name: "Gaming console", Icon: Gamepad2, months: 6 },
  { name: "Trip", Icon: Plane, months: 4 },
  { name: "Bike", Icon: Bike, months: 12 },
  { name: "Emergency fund", Icon: ShieldCheck, months: 12 },
  { name: "Course fees", Icon: GraduationCap, months: 6 },
] as const;

/** One-tap amounts to log on a goal's card. */
const quickAmounts = [10_000n, 50_000n, 100_000n];
const savedOn = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  timeZone: "Asia/Kolkata",
});

const optionNames: Record<SavingsOption["id"], string> = {
  "hit-date": "Hit the target date",
  hybrid: "Hybrid: pocket money + extra income",
  "save-80": "Save 80% of pocket money",
  "save-60": "Save 60% of pocket money",
};

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new Error("The server returned an unreadable response.");
  }
}

function getErrorMessage(body: unknown, fallback: string) {
  if (
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof body.error === "object" &&
    body.error !== null &&
    "message" in body.error &&
    typeof body.error.message === "string"
  ) {
    return body.error.message;
  }
  return fallback;
}

function rupeesToPaise(value: string) {
  return parseRupees(value.trim()).toString();
}

function monthsForDate(value: string) {
  return getGoalMonthsRemaining(new Date(`${value}T00:00:00.000Z`));
}

function toPlannableGoal(goal: GoalView): PlannableGoal {
  return {
    id: goal.id,
    priority: goal.priority,
    targetPaise: BigInt(goal.targetPaise),
    alreadySavedPaise: BigInt(goal.alreadySavedPaise),
    targetDate: goal.targetDate
      ? new Date(`${goal.targetDate}T00:00:00.000Z`)
      : null,
    targetMonths: goal.targetMonths,
    plannedMonthlyPaise:
      goal.plannedMonthlyPaise === null
        ? null
        : BigInt(goal.plannedMonthlyPaise),
    plannedMonths: goal.plannedMonths,
    completedCycles: goal.completedCycles,
  };
}

/** What the goal being typed needs each month, or null until it is valid. */
/**
 * The one-tap amounts that fit what is left, and the exact amount left when
 * that is small, so the last bit of a goal is one tap too.
 */
function quickAddAmounts(remainingPaise: bigint) {
  const amounts = quickAmounts
    .filter((amountPaise) => amountPaise < remainingPaise)
    .map((amountPaise) => ({ amountPaise, finishes: false }));
  if (remainingPaise > 0n && remainingPaise <= quickAmounts.at(-1)!) {
    amounts.push({ amountPaise: remainingPaise, finishes: true });
  }
  return amounts;
}

/** The new contribution's id and the goal's saved total, from the server. */
function readSavedContribution(body: unknown) {
  if (typeof body !== "object" || body === null || !("data" in body)) {
    return null;
  }
  const data = body.data as { id?: unknown; alreadySavedPaise?: unknown };
  if (
    typeof data?.id !== "string" ||
    typeof data.alreadySavedPaise !== "string" ||
    !/^\d+$/.test(data.alreadySavedPaise)
  ) {
    return null;
  }
  return { id: data.id, alreadySavedPaise: BigInt(data.alreadySavedPaise) };
}

function previewGoal(form: GoalForm) {
  try {
    const targetPaise = BigInt(rupeesToPaise(form.targetAmount));
    const savedPaise = BigInt(rupeesToPaise(form.savedAmount || "0"));
    const months =
      form.schedule === "months"
        ? Number(form.months)
        : form.targetDate
          ? monthsForDate(form.targetDate)
          : Number.NaN;
    if (targetPaise <= 0n || !Number.isSafeInteger(months) || months < 1) {
      return null;
    }
    const remainingPaise =
      targetPaise > savedPaise ? targetPaise - savedPaise : 0n;
    const monthlyPaise =
      (remainingPaise + BigInt(months) - 1n) / BigInt(months);
    return { months, remainingPaise, monthlyPaise };
  } catch {
    return null;
  }
}

function toSaveRatio(percent: string) {
  const ratio = Number(percent) / 100;
  return Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0;
}

// "save-60" uses the user's own saving limit, which need not be 60%.
function getOptionName(
  id: SavingsOption["id"],
  fromPocketPaise: string | null,
  monthlyIncomePaise: string,
) {
  const income = BigInt(monthlyIncomePaise);
  return id === "save-60" && fromPocketPaise !== null && income > 0n
    ? `Save ${(BigInt(fromPocketPaise) * 100n) / income}% of pocket money`
    : optionNames[id];
}

function formatAsOfDate(value: string, precision: "day" | "month") {
  return new Intl.DateTimeFormat("en-IN", {
    ...(precision === "month"
      ? { month: "short", year: "numeric" }
      : { dateStyle: "medium" as const }),
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00.000Z`));
}

const instrumentTypeLabels = {
  fd: "Fixed deposit",
  rd: "Recurring deposit",
  t_bill: "Treasury bill",
  bond: "Bond",
  savings_account: "Savings account",
} as const;

export function GoalsDashboard({
  initialGoals,
  initialIncomes,
  categorySpending,
  habits,
  monthlyIncomePaise,
  cycleDay,
  userId,
}: {
  initialGoals: GoalView[];
  initialIncomes: IncomeView[];
  categorySpending: CategorySpendView[];
  habits: HabitView[];
  monthlyIncomePaise: string;
  cycleDay: number;
  userId: string;
}) {
  const router = useRouter();
  const [referenceNow] = useState(() => new Date());
  const [incomeInput, setIncomeInput] = useState(
    (BigInt(monthlyIncomePaise) / 100n).toString(),
  );
  const [maxSavePercent, setMaxSavePercent] = useState("60");
  const [annualInterestPercent, setAnnualInterestPercent] = useState("0");
  const [cycleDayInput, setCycleDayInput] = useState(String(cycleDay));
  const [incomeDescription, setIncomeDescription] = useState("");
  const [incomeAmount, setIncomeAmount] = useState("");
  const [incomeDate, setIncomeDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [affordabilityInput, setAffordabilityInput] = useState("");
  const [affordabilityPricePaise, setAffordabilityPricePaise] = useState<
    string | null
  >(null);
  const [affordabilityError, setAffordabilityError] = useState("");
  const [goalForm, setGoalForm] = useState<GoalForm>(emptyGoalForm);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [planGoalId, setPlanGoalId] = useState<string | null>(null);
  const [plan, setPlan] = useState<PlanView | null>(null);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  // The savings just logged, so the notice can offer to take them back.
  const [lastSaved, setLastSaved] = useState<{
    goalId: string;
    id: string;
    amountPaise: bigint;
    notice: string;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const [celebratingGoalId, setCelebratingGoalId] = useState<string | null>(
    null,
  );
  // Savings logged offline, by goal, until they reach the server.
  const [queuedSavings, setQueuedSavings] = useState<
    ReadonlyMap<string, bigint>
  >(() => new Map());
  useEffect(
    () =>
      watchPendingChanges(userId, (changes) => {
        const byGoal = new Map<string, bigint>();
        for (const { kind, goalId, amountPaise, error } of changes) {
          if (kind !== "contribution" || !goalId || !amountPaise || error) {
            continue;
          }
          byGoal.set(goalId, (byGoal.get(goalId) ?? 0n) + BigInt(amountPaise));
        }
        setQueuedSavings(byGoal);
      }),
    [userId],
  );
  /** Saved so far, counting savings still waiting to sync. */
  const savedPaiseOf = (goal: GoalView) =>
    BigInt(goal.alreadySavedPaise) + (queuedSavings.get(goal.id) ?? 0n);
  const hiddenTips = parseHiddenTips(
    useSyncExternalStore(
      subscribeHiddenTips,
      () => readHiddenTips(userId),
      () => "[]",
    ),
  );
  const targetAmountRef = useRef<HTMLInputElement>(null);
  const plannableGoals = initialGoals.map(toPlannableGoal);
  const portfolio = allocateGoals({
    monthlyIncomePaise: BigInt(monthlyIncomePaise),
    maxSaveRatio: toSaveRatio(maxSavePercent),
    goals: plannableGoals,
    now: referenceNow,
  });
  const portfolioRows = portfolio.allocations.map((allocation) => ({
    ...allocation,
    goal: initialGoals.find(({ id }) => id === allocation.goalId)!,
  }));
  const savingsGapPaise = initialGoals.reduce(
    (total, goal) =>
      goal.monthlyStatus === "behind"
        ? total + BigInt(goal.behindByPaise)
        : total,
    0n,
  );
  const categoryTrimSuggestion = suggestCategoryTrims(
    categorySpending.map(({ categoryName, amountPaise }) => ({
      categoryName,
      amountPaise: BigInt(amountPaise),
    })),
    savingsGapPaise,
  );
  // Tips are for the first goal still being saved for, by priority.
  const focusGoal =
    initialGoals.find(
      (goal) => savedPaiseOf(goal) < BigInt(goal.targetPaise),
    ) ?? null;
  const savingsTips = focusGoal
    ? suggestSavingsTips({
        habits: habits
          .filter(({ name }) => !hiddenTips.includes(hiddenTipKey(name)))
          .map(({ name, times, totalPaise }) => ({
            name,
            times,
            totalPaise: BigInt(totalPaise),
          })),
        remainingPaise: BigInt(focusGoal.targetPaise) - savedPaiseOf(focusGoal),
        monthlySavingPaise: monthlySavingForGoal(
          toPlannableGoal(focusGoal),
          portfolio,
        ),
      })
    : [];
  const goalPreview = previewGoal(goalForm);
  // What the savings budget has left once the other goals take their share.
  const freeBudgetPaise = (() => {
    const free = portfolio.allocations.reduce(
      (left, { goalId, monthlyAllocatedPaise }) =>
        goalId === editingGoalId ? left : left - monthlyAllocatedPaise,
      portfolio.monthlyBudgetPaise,
    );
    return free > 0n ? free : 0n;
  })();

  function updateGoalForm(changes: Partial<GoalForm>) {
    setGoalForm((current) => ({ ...current, ...changes }));
  }

  function calculateAffordability(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAffordabilityError("");
    try {
      const pricePaise = BigInt(rupeesToPaise(affordabilityInput));
      if (pricePaise <= 0n) {
        throw new Error("Enter a price greater than zero.");
      }
      setAffordabilityPricePaise(pricePaise.toString());
    } catch (cause) {
      setAffordabilityPricePaise(null);
      setAffordabilityError(
        cause instanceof Error ? cause.message : "Enter a valid price.",
      );
    }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setFormError("");
    setNotice("");
    try {
      if (!/^\d+$/.test(incomeInput)) {
        throw new Error("Enter monthly income as whole rupees.");
      }
      const response = await fetch("/api/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          monthlyIncomePaise: (BigInt(incomeInput) * 100n).toString(),
          cycleDay: Number(cycleDayInput),
        }),
      });
      const body = await readJson(response);
      if (!response.ok)
        throw new Error(getErrorMessage(body, "Could not save income."));
      setNotice("Monthly income and cycle day saved.");
      setPlan(null);
      router.refresh();
    } catch (cause) {
      setFormError(
        cause instanceof Error ? cause.message : "Could not save income.",
      );
    } finally {
      setPending(false);
    }
  }

  async function addExtraIncome(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setFormError("");
    setNotice("");
    try {
      const response = await fetch("/api/income", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId: randomId(),
          description: incomeDescription,
          amountPaise: rupeesToPaise(incomeAmount),
          receivedAt: incomeDate,
        }),
      });
      const body = await readJson(response);
      if (!response.ok)
        throw new Error(
          getErrorMessage(body, "Could not record extra income."),
        );
      setIncomeDescription("");
      setIncomeAmount("");
      setNotice("Extra income recorded.");
      router.refresh();
    } catch (cause) {
      setFormError(
        cause instanceof Error ? cause.message : "Could not record income.",
      );
    } finally {
      setPending(false);
    }
  }

  async function removeExtraIncome(id: string) {
    setPending(true);
    setFormError("");
    try {
      const response = await fetch(`/api/income/${id}`, { method: "DELETE" });
      const body = await readJson(response);
      if (!response.ok)
        throw new Error(getErrorMessage(body, "Could not remove income."));
      setNotice("Extra income removed.");
      router.refresh();
    } catch (cause) {
      setFormError(
        cause instanceof Error ? cause.message : "Could not remove income.",
      );
    } finally {
      setPending(false);
    }
  }

  function formPayload() {
    const targetPaise = rupeesToPaise(goalForm.targetAmount);
    const alreadySavedPaise = rupeesToPaise(goalForm.savedAmount || "0");
    const schedule =
      goalForm.schedule === "months"
        ? { targetMonths: Number(goalForm.months) }
        : { targetDate: goalForm.targetDate };
    const months =
      goalForm.schedule === "months"
        ? Number(goalForm.months)
        : monthsForDate(goalForm.targetDate);
    return {
      payload: {
        name: goalForm.name.trim(),
        targetPaise,
        alreadySavedPaise,
        priority: Number(goalForm.priority),
        ...schedule,
      },
      months,
    };
  }

  async function saveGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setFormError("");
    setNotice("");
    try {
      const { payload, months } = formPayload();
      const simulation = await fetch("/api/planner/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: payload.name,
          targetPaise: payload.targetPaise,
          alreadySavedPaise: payload.alreadySavedPaise,
          months,
          maxSaveRatio: toSaveRatio(maxSavePercent),
          annualInterestRateBps: Math.round(
            Number(annualInterestPercent) * 100,
          ),
        }),
      });
      const simulationBody = await readJson(simulation);
      if (!simulation.ok) {
        throw new Error(
          getErrorMessage(
            simulationBody,
            "Could not calculate the savings plan.",
          ),
        );
      }
      const parsedPlan =
        typeof simulationBody === "object" &&
        simulationBody !== null &&
        "data" in simulationBody
          ? plannerSimulationResponseSchema.safeParse(simulationBody.data)
          : null;
      if (!parsedPlan?.success) {
        throw new Error("The planner returned an invalid response.");
      }
      const response = await fetch(
        editingGoalId ? `/api/goals/${editingGoalId}` : "/api/goals",
        {
          method: editingGoalId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            editingGoalId ? payload : { ...payload, clientId: randomId() },
          ),
        },
      );
      const body = await readJson(response);
      if (!response.ok)
        throw new Error(getErrorMessage(body, "Could not save goal."));
      if (
        typeof body !== "object" ||
        body === null ||
        !("data" in body) ||
        typeof body.data !== "object" ||
        body.data === null ||
        !("id" in body.data) ||
        typeof body.data.id !== "string"
      ) {
        throw new Error("The server returned an invalid saved goal.");
      }
      setPlan(parsedPlan.data);
      setPlanGoalId(body.data.id);
      setNotice(editingGoalId ? "Goal updated." : "Goal created.");
      setEditingGoalId(null);
      setGoalForm(emptyGoalForm);
      router.refresh();
    } catch (cause) {
      setFormError(
        cause instanceof Error ? cause.message : "Could not save goal.",
      );
    } finally {
      setPending(false);
    }
  }

  async function chooseOption(option: SavingsOption) {
    if (!plan || !planGoalId) {
      setFormError("Save the goal before selecting a plan.");
      return;
    }
    setPending(true);
    setFormError("");
    try {
      const response = await fetch(`/api/goals/${planGoalId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selectedOptionId: option.id,
          maxSaveRatio: toSaveRatio(maxSavePercent),
          annualInterestRateBps: plan.annualInterestRateBps,
        }),
      });
      const body = await readJson(response);
      if (!response.ok)
        throw new Error(getErrorMessage(body, "Could not select this plan."));
      setNotice(
        `${getOptionName(option.id, option.fromPocketPaise, plan.monthlyIncomePaise)} selected.`,
      );
      router.refresh();
    } catch (cause) {
      setFormError(
        cause instanceof Error ? cause.message : "Could not select plan.",
      );
    } finally {
      setPending(false);
    }
  }

  /** Logs savings toward a goal; true once it is recorded or queued. */
  async function recordContribution(
    goal: GoalView,
    amountPaise: bigint,
  ): Promise<boolean> {
    const targetPaise = BigInt(goal.targetPaise);
    const savedPaise = savedPaiseOf(goal);
    const remainingPaise =
      targetPaise > savedPaise ? targetPaise - savedPaise : 0n;
    if (amountPaise > remainingPaise) {
      setNotice("");
      setFormError(overTargetMessage(goal.name, remainingPaise));
      return false;
    }
    setPending(true);
    setFormError("");
    setNotice("");
    const payload = {
      clientId: randomId(),
      amountPaise: amountPaise.toString(),
    };
    async function saveOffline() {
      await enqueueContribution(goal.id, payload, userId);
      await registerBackgroundSync();
      setLastSaved(null);
      if (savedPaise + amountPaise >= targetPaise) {
        setCelebratingGoalId(goal.id);
      }
      setNotice(
        `${formatRupees(amountPaise)} saved offline for ${goal.name}. It syncs when you are back online.`,
      );
      return true;
    }
    try {
      if (!navigator.onLine) return await saveOffline();
      let response: Response;
      try {
        await refreshSessionToken();
        response = await fetch(`/api/goals/${goal.id}/contributions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      } catch {
        return await saveOffline();
      }
      const body = await readJson(response);
      if (!response.ok)
        throw new Error(getErrorMessage(body, "Could not record savings."));
      const saved = readSavedContribution(body);
      // The server's total, as the page's may be out of date.
      const nowSavedPaise =
        saved?.alreadySavedPaise ?? savedPaise + amountPaise;
      if (
        nowSavedPaise >= targetPaise &&
        nowSavedPaise - amountPaise < targetPaise
      ) {
        setCelebratingGoalId(goal.id);
      }
      const message = `${formatRupees(amountPaise)} added to ${goal.name}.`;
      setNotice(message);
      setLastSaved(
        saved
          ? { goalId: goal.id, id: saved.id, amountPaise, notice: message }
          : null,
      );
      router.refresh();
      return true;
    } catch (cause) {
      setFormError(
        cause instanceof Error ? cause.message : "Could not record savings.",
      );
      return false;
    } finally {
      setPending(false);
    }
  }

  async function addContribution(
    event: FormEvent<HTMLFormElement>,
    goal: GoalView,
  ) {
    event.preventDefault();
    const formElement = event.currentTarget;
    let amountPaise: bigint;
    try {
      amountPaise = BigInt(
        rupeesToPaise(String(new FormData(formElement).get("amount") ?? "")),
      );
      if (amountPaise <= 0n) throw new Error();
    } catch {
      setFormError("Enter the amount you saved, like 500.");
      return;
    }
    if (await recordContribution(goal, amountPaise)) formElement.reset();
  }

  /** Takes back savings logged by mistake. */
  async function removeSaving(
    goal: GoalView,
    saving: { id: string; amountPaise: bigint },
  ) {
    setFormError("");
    setNotice("");
    setLastSaved(null);
    if (!navigator.onLine) {
      setFormError("Connect to the internet to change logged savings.");
      return;
    }
    setPending(true);
    try {
      await refreshSessionToken();
      const response = await fetch(
        `/api/goals/${goal.id}/contributions/${saving.id}`,
        { method: "DELETE" },
      );
      const body = await readJson(response);
      if (!response.ok)
        throw new Error(getErrorMessage(body, "Could not remove savings."));
      if (celebratingGoalId === goal.id) setCelebratingGoalId(null);
      setNotice(`${formatRupees(saving.amountPaise)} taken off ${goal.name}.`);
      router.refresh();
    } catch (cause) {
      setFormError(
        cause instanceof Error ? cause.message : "Could not remove savings.",
      );
    } finally {
      setPending(false);
    }
  }

  async function deleteGoal(goalId: string) {
    setPending(true);
    setFormError("");
    try {
      const response = await fetch(`/api/goals/${goalId}`, {
        method: "DELETE",
      });
      const body = await readJson(response);
      if (!response.ok)
        throw new Error(getErrorMessage(body, "Could not delete goal."));
      setNotice("Goal deleted.");
      setPlan(null);
      setPlanGoalId(null);
      router.refresh();
    } catch (cause) {
      setFormError(
        cause instanceof Error ? cause.message : "Could not delete goal.",
      );
    } finally {
      setPending(false);
    }
  }

  function editGoal(goal: GoalView) {
    setEditingGoalId(goal.id);
    setPlanGoalId(null);
    setGoalForm({
      name: goal.name,
      targetAmount: formatRupees(BigInt(goal.targetPaise)).replace(/^₹/, ""),
      savedAmount: formatRupees(BigInt(goal.alreadySavedPaise)).replace(
        /^₹/,
        "",
      ),
      priority: String(goal.priority),
      schedule: "date",
      months: String(goal.targetMonths ?? 6),
      targetDate: goal.targetDate ?? "",
    });
    setPlan(null);
  }

  return (
    <div className="mt-8 space-y-10">
      {formError ? (
        <p
          className="border-l-2 border-red-600 pl-3 py-1 text-sm text-red-800 dark:text-red-300"
          role="alert"
        >
          {formError}
        </p>
      ) : null}
      {notice ? (
        <p className="border-l-2 border-ink pl-3 text-sm" role="status">
          {notice}
          {lastSaved?.notice === notice ? (
            <button
              className="pressable ml-2 rounded-full px-2 py-0.5 font-semibold underline underline-offset-2 hover:bg-secondary"
              disabled={pending}
              onClick={() => {
                const goal = initialGoals.find(
                  ({ id }) => id === lastSaved.goalId,
                );
                if (goal) void removeSaving(goal, lastSaved);
              }}
              type="button"
            >
              Undo
            </button>
          ) : null}
        </p>
      ) : null}

      <section className="enter">
        <div className="flex items-baseline justify-between gap-3 border-b pb-3">
          <h2 className="font-heading text-2xl font-semibold">Your goals</h2>
          {initialGoals.length ? (
            <p className="text-sm text-muted-foreground tabular-nums">
              {initialGoals.length}
            </p>
          ) : null}
        </div>
        {initialGoals.length ? (
          <ul className="mt-4 space-y-4">
            {initialGoals.map((goal) => {
              const target = BigInt(goal.targetPaise);
              const saved = savedPaiseOf(goal);
              const queuedPaise = queuedSavings.get(goal.id) ?? 0n;
              const remainingPaise = target > saved ? target - saved : 0n;
              const funded = remainingPaise === 0n;
              const plannableGoal = toPlannableGoal(goal);
              const monthsLeft = Math.max(
                1,
                goalMonthsRemaining(plannableGoal, referenceNow),
              );
              const onTrackMonthlyPaise =
                (remainingPaise + BigInt(monthsLeft) - 1n) / BigInt(monthsLeft);
              const recommendations = recommendInstruments(
                plannableGoal,
                portfolio,
                referenceNow,
              );
              const progress = Math.min(
                100,
                Number(target > 0n ? (saved * 10_000n) / target : 0n) / 100,
              );
              return (
                <li
                  className="rounded-2xl border bg-card p-5 shadow-sm"
                  key={goal.id}
                >
                  {celebratingGoalId === goal.id ? (
                    <GoalCelebration
                      name={goal.name}
                      onClose={() => setCelebratingGoalId(null)}
                    />
                  ) : null}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div
                        aria-label={`${goal.name}: ${progress.toFixed(1)}% saved`}
                        className="shrink-0"
                        role="img"
                      >
                        <svg
                          aria-hidden="true"
                          className="size-16"
                          viewBox="0 0 44 44"
                        >
                          <circle
                            cx="22"
                            cy="22"
                            fill="none"
                            pathLength="100"
                            r="18"
                            stroke="currentColor"
                            strokeDasharray="100 100"
                            strokeWidth="4"
                            className="text-muted"
                          />
                          <circle
                            cx="22"
                            cy="22"
                            fill="none"
                            pathLength="100"
                            r="18"
                            stroke="currentColor"
                            strokeDasharray={`${progress} 100`}
                            strokeLinecap="round"
                            strokeWidth="4"
                            className="text-ink transition-[stroke-dasharray] duration-700"
                            transform="rotate(-90 22 22)"
                          />
                          <text
                            className="fill-current text-[9px] font-semibold text-foreground"
                            dominantBaseline="middle"
                            textAnchor="middle"
                            x="22"
                            y="22"
                          >
                            {Math.round(progress)}%
                          </text>
                        </svg>
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-heading text-lg font-semibold">
                          {goal.name}
                        </h3>
                        <p className="mt-0.5 text-sm text-muted-foreground">
                          <Amount
                            className="display-number text-base text-foreground"
                            paise={saved}
                          />{" "}
                          saved of {formatRupees(target)}
                        </p>
                        {queuedPaise > 0n ? (
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {formatRupees(queuedPaise)} waiting to sync
                          </p>
                        ) : null}
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Priority {goal.priority} · {monthsLeft} months left
                        </p>
                      </div>
                    </div>
                    <div className="-mr-2 flex">
                      <button
                        className="pressable rounded-full px-2.5 py-1 text-xs font-semibold text-foreground/80 hover:bg-secondary hover:text-foreground"
                        onClick={() => editGoal(goal)}
                        type="button"
                      >
                        Edit
                      </button>
                      <button
                        className="pressable rounded-full px-2.5 py-1 text-xs font-semibold text-destructive hover:bg-destructive/10"
                        disabled={pending}
                        onClick={() => void deleteGoal(goal.id)}
                        type="button"
                      >
                        Delete
                      </button>
                    </div>
                  </div>

                  {funded ? null : (
                    <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-muted/60 p-3 text-sm">
                      <div>
                        <dt className="text-xs text-muted-foreground">
                          Left to save
                        </dt>
                        <dd className="mt-0.5 font-semibold tabular-nums">
                          {formatRupees(remainingPaise)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">
                          To stay on track
                        </dt>
                        <dd className="mt-0.5 font-semibold tabular-nums">
                          {formatRupees(onTrackMonthlyPaise)} a month
                        </dd>
                      </div>
                    </dl>
                  )}

                  <p
                    className={`mt-3 inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${
                      goal.monthlyStatus === "behind" && !funded
                        ? "bg-warm-soft text-warm-ink"
                        : "bg-wash text-ink"
                    }`}
                  >
                    {goal.monthlyStatus === "done" || funded
                      ? "Goal funded"
                      : goal.monthlyStatus === "behind"
                        ? `Behind by ${formatRupees(BigInt(goal.behindByPaise))} this cycle`
                        : `On track · ${goal.completedCycles} completed cycles`}
                  </p>
                  {goal.selectedOptionId ? (
                    <p className="mt-2 text-sm text-muted-foreground">
                      Plan:{" "}
                      {getOptionName(
                        goal.selectedOptionId as SavingsOption["id"],
                        goal.plannedPocketPaise,
                        monthlyIncomePaise,
                      )}{" "}
                      · {formatRupees(BigInt(goal.plannedMonthlyPaise ?? "0"))}
                      /month
                      {goal.plannedMonths
                        ? ` · ${goal.plannedMonths} months`
                        : ""}
                    </p>
                  ) : null}

                  {funded ? null : (
                    <div className="mt-4 space-y-2">
                      <div
                        aria-label={`Quick add to ${goal.name}`}
                        className="flex flex-wrap gap-2"
                        role="group"
                      >
                        {quickAddAmounts(remainingPaise).map(
                          ({ amountPaise, finishes }) => (
                            <button
                              aria-label={`Add ${formatRupees(amountPaise)} to ${goal.name}`}
                              className="pressable rounded-full border px-3 py-1.5 text-sm font-medium tabular-nums hover:bg-secondary disabled:opacity-50"
                              disabled={pending}
                              key={amountPaise.toString()}
                              onClick={() =>
                                void recordContribution(goal, amountPaise)
                              }
                              type="button"
                            >
                              +{formatRupees(amountPaise)}
                              {finishes ? " to finish" : ""}
                            </button>
                          ),
                        )}
                      </div>
                      <form
                        className="flex flex-wrap gap-2"
                        onSubmit={(event) => void addContribution(event, goal)}
                      >
                        <label
                          className="sr-only"
                          htmlFor={`contribution-${goal.id}`}
                        >
                          Contribution amount in rupees
                        </label>
                        <input
                          className="w-40 rounded-lg border px-3 py-2 text-sm"
                          id={`contribution-${goal.id}`}
                          inputMode="decimal"
                          name="amount"
                          placeholder="Other amount (₹)"
                          required
                        />
                        <button
                          className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground"
                          disabled={pending}
                          type="submit"
                        >
                          Log savings
                        </button>
                      </form>
                    </div>
                  )}

                  {goal.recentSavings.length ? (
                    <details className="mt-4 border-t pt-3">
                      <summary className="text-sm font-medium">
                        Savings history
                      </summary>
                      <ul
                        aria-label={`Savings logged for ${goal.name}`}
                        className="mt-2 divide-y text-sm"
                      >
                        {goal.recentSavings.map((saving) => {
                          const amountPaise = BigInt(saving.amountPaise);
                          const day = savedOn.format(
                            new Date(saving.contributedAt),
                          );
                          return (
                            <li
                              className="flex items-center justify-between gap-3 py-2"
                              key={saving.id}
                            >
                              <span>
                                <span className="font-medium tabular-nums">
                                  {formatRupees(amountPaise)}
                                </span>{" "}
                                <span className="text-muted-foreground">
                                  on {day}
                                </span>
                              </span>
                              <button
                                aria-label={`Remove ${formatRupees(amountPaise)} saved on ${day}`}
                                className="pressable rounded-full px-2.5 py-1 text-xs font-semibold text-destructive hover:bg-destructive/10"
                                disabled={pending}
                                onClick={() =>
                                  void removeSaving(goal, {
                                    id: saving.id,
                                    amountPaise,
                                  })
                                }
                                type="button"
                              >
                                Remove
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  ) : null}

                  <details className="group mt-4 border-t pt-3">
                    <summary className="text-sm font-medium">
                      Where to keep this money
                    </summary>
                    <section
                      className="mt-3"
                      aria-label={`${goal.name} investment education`}
                    >
                      <p className="text-xs text-muted-foreground">
                        Estimates use the displayed rates and your planned
                        monthly savings. Confirm terms with the provider before
                        acting.
                      </p>
                      <ul className="row-list mt-3">
                        {recommendations.map((recommendation) => {
                          const stale = isRateStale(recommendation.asOf);
                          return (
                            <li
                              className="py-3 text-sm"
                              key={recommendation.id}
                            >
                              <span className="text-xs text-muted-foreground">
                                {instrumentTypeLabels[recommendation.type]}
                                {recommendation.rank
                                  ? ` · #${recommendation.rank}`
                                  : " · Not eligible"}
                              </span>
                              <h4 className="font-medium">
                                {recommendation.name}
                              </h4>
                              <p className="mt-2 text-xs text-muted-foreground">
                                <span className="font-medium">Why this:</span>{" "}
                                {recommendation.reason}
                              </p>
                              <p className="mt-2">
                                Expected interest:{" "}
                                {recommendation.expectedInterestPaise === null
                                  ? recommendation.eligible
                                    ? "Not available"
                                    : "Not estimated (ineligible)"
                                  : formatRupees(
                                      recommendation.expectedInterestPaise,
                                    )}
                              </p>
                              <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                                <span className="rounded-full bg-wash px-2.5 py-1 text-ink">
                                  Risk: {recommendation.risk}
                                </span>
                                <span className="rounded-full bg-wash px-2.5 py-1 text-ink">
                                  Liquidity: {recommendation.liquidity}
                                </span>
                              </div>
                              <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                <span>
                                  As of{" "}
                                  {formatAsOfDate(
                                    recommendation.asOf,
                                    recommendation.asOfPrecision,
                                  )}
                                </span>
                                {stale ? (
                                  <span className="rounded-full bg-amber-100 dark:bg-amber-950/60 px-2 py-1 text-amber-900 dark:text-amber-300">
                                    Rate may be outdated
                                  </span>
                                ) : null}
                              </p>
                              <a
                                className="mt-2 inline-block text-xs underline"
                                href={recommendation.sourceUrl}
                                rel="noreferrer"
                                target="_blank"
                              >
                                Source: {recommendation.provider}
                              </a>
                            </li>
                          );
                        })}
                      </ul>
                      <p className="mt-3 text-xs font-medium text-muted-foreground">
                        Education only, not investment advice. MoneyX does not
                        offer or execute investments.
                      </p>
                    </section>
                  </details>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState kind="goals">
            No goals yet. Create one to see your savings plan.
          </EmptyState>
        )}
      </section>

      {plan ? (
        <section className="enter border-t border-border/70 pt-8">
          <h2 className="text-xl font-semibold">
            Goal planner · {plan.goal.name}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Save {formatRupees(BigInt(plan.requiredMonthlyPaise))} per month for{" "}
            {plan.goal.months} months.
          </p>
          {!plan.feasibleFromIncome ? (
            <p className="mt-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 p-3 text-sm text-amber-900 dark:text-amber-300">
              This goal is not reachable from pocket money alone. The monthly
              gap against all income is{" "}
              {formatRupees(BigInt(plan.shortfallMonthlyPaise))}.
            </p>
          ) : null}
          {plan.status === "done" ? (
            <p className="mt-3 rounded-lg bg-green-50 dark:bg-green-950/40 p-3 text-sm text-green-900 dark:text-green-300">
              This goal is already funded.
            </p>
          ) : (
            <ul className="mt-4 divide-y border-y">
              {plan.options.map((option) => (
                <li className="py-3" key={option.id}>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-medium">
                      {getOptionName(
                        option.id,
                        option.fromPocketPaise,
                        plan.monthlyIncomePaise,
                      )}
                    </h3>
                    {option.id === "hybrid" ? (
                      <span className="rounded-full bg-green-50 dark:bg-green-950/40 px-2 py-1 text-xs text-green-800 dark:text-green-400">
                        Recommended
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Pocket: {formatRupees(BigInt(option.fromPocketPaise))}/mo
                    {option.extraEarnPaise !== "0"
                      ? ` · Extra: ${formatRupees(BigInt(option.extraEarnPaise))}/mo`
                      : ""}
                  </p>
                  <p className="mt-1 text-sm">{option.months} months</p>
                  <button
                    className="mt-3 rounded-lg bg-primary px-3 py-1.5 text-sm text-primary-foreground"
                    disabled={pending}
                    onClick={() => void chooseOption(option)}
                    type="button"
                  >
                    Pick this plan
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <section className="enter border-t border-border/70 pt-8">
        <h2 className="text-xl font-semibold">
          {editingGoalId ? "Edit goal" : "Create a savings goal"}
        </h2>
        {editingGoalId ? null : (
          <div className="mt-3">
            <p className="text-sm text-muted-foreground">
              Start from a common goal, or name your own.
            </p>
            <div
              aria-label="Goal ideas"
              className="mt-2 flex flex-wrap gap-2"
              role="group"
            >
              {goalTemplates.map(({ name, Icon, months }) => (
                <button
                  aria-pressed={goalForm.name === name}
                  className="pressable inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium hover:bg-secondary aria-pressed:border-ink aria-pressed:bg-accent aria-pressed:text-accent-foreground"
                  key={name}
                  onClick={() => {
                    updateGoalForm({
                      name,
                      schedule: "months",
                      months: String(months),
                    });
                    targetAmountRef.current?.focus();
                  }}
                  type="button"
                >
                  <Icon aria-hidden="true" size={16} />
                  {name}
                </button>
              ))}
            </div>
          </div>
        )}
        <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={saveGoal}>
          <label className="text-sm font-medium">
            Goal name
            <input
              className="mt-1.5 block w-full rounded-xl border px-3.5 py-2.5 font-normal"
              maxLength={120}
              onChange={(event) =>
                updateGoalForm({
                  name: event.currentTarget.value,
                })
              }
              required
              value={goalForm.name}
            />
          </label>
          <label className="text-sm font-medium">
            Target amount (₹)
            <input
              className="mt-1.5 block w-full rounded-xl border px-3.5 py-2.5 font-normal"
              inputMode="decimal"
              onChange={(event) =>
                updateGoalForm({
                  targetAmount: event.currentTarget.value,
                })
              }
              placeholder="e.g. 25000"
              ref={targetAmountRef}
              required
              value={goalForm.targetAmount}
            />
          </label>
          <label className="text-sm font-medium">
            Already saved (₹)
            <input
              className="mt-1.5 block w-full rounded-xl border px-3.5 py-2.5 font-normal"
              inputMode="decimal"
              onChange={(event) =>
                updateGoalForm({
                  savedAmount: event.currentTarget.value,
                })
              }
              required
              value={goalForm.savedAmount}
            />
          </label>
          <label className="text-sm font-medium">
            Deadline type
            <select
              className="mt-1 block w-full rounded-lg border bg-card px-3 py-2 font-normal"
              onChange={(event) =>
                updateGoalForm({
                  schedule: event.currentTarget.value as GoalForm["schedule"],
                })
              }
              value={goalForm.schedule}
            >
              <option value="months">Number of months</option>
              <option value="date">Target date</option>
            </select>
          </label>
          {goalForm.schedule === "months" ? (
            <label className="text-sm font-medium">
              Months to target
              <input
                className="mt-1.5 block w-full rounded-xl border px-3.5 py-2.5 font-normal"
                max="600"
                min="1"
                onChange={(event) =>
                  updateGoalForm({
                    months: event.currentTarget.value,
                  })
                }
                required
                type="number"
                value={goalForm.months}
              />
            </label>
          ) : (
            <label className="text-sm font-medium">
              Target date
              <input
                className="mt-1.5 block w-full rounded-xl border px-3.5 py-2.5 font-normal"
                min={new Date().toISOString().slice(0, 10)}
                onChange={(event) =>
                  updateGoalForm({
                    targetDate: event.currentTarget.value,
                  })
                }
                required
                type="date"
                value={goalForm.targetDate}
              />
            </label>
          )}
          <p
            aria-live="polite"
            className="rounded-xl bg-muted/60 p-3 text-sm sm:col-span-2"
          >
            {goalPreview === null ? (
              <span className="text-muted-foreground">
                Enter an amount and a deadline to see what it takes each month.
              </span>
            ) : goalPreview.remainingPaise === 0n ? (
              "You've already saved enough for this."
            ) : (
              <>
                <span className="font-semibold">
                  That&apos;s {formatRupees(goalPreview.monthlyPaise)} a month
                </span>{" "}
                for {goalPreview.months}{" "}
                {goalPreview.months === 1 ? "month" : "months"}.{" "}
                <span className="text-muted-foreground">
                  {goalPreview.monthlyPaise <= freeBudgetPaise
                    ? `It fits: your savings budget has ${formatRupees(freeBudgetPaise)} a month free.`
                    : `Your savings budget has ${formatRupees(freeBudgetPaise)} a month free, so the plan will show ways to close the gap.`}
                </span>
              </>
            )}
          </p>
          <details className="sm:col-span-2">
            <summary className="text-sm font-medium">More options</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">
                Priority
                <input
                  className="mt-1.5 block w-full rounded-xl border px-3.5 py-2.5 font-normal"
                  max="100"
                  min="1"
                  onChange={(event) =>
                    updateGoalForm({
                      priority: event.currentTarget.value,
                    })
                  }
                  required
                  type="number"
                  value={goalForm.priority}
                />
              </label>
              <label className="text-sm font-medium">
                Maximum pocket-money saving (%)
                <input
                  className="mt-1.5 block w-full rounded-xl border px-3.5 py-2.5 font-normal"
                  max="100"
                  min="0"
                  onChange={(event) =>
                    setMaxSavePercent(event.currentTarget.value)
                  }
                  required
                  type="number"
                  value={maxSavePercent}
                />
              </label>
              <label className="text-sm font-medium">
                Optional annual interest (%)
                <input
                  className="mt-1.5 block w-full rounded-xl border px-3.5 py-2.5 font-normal"
                  max="10000"
                  min="0"
                  onChange={(event) =>
                    setAnnualInterestPercent(event.currentTarget.value)
                  }
                  step="0.01"
                  type="number"
                  value={annualInterestPercent}
                />
              </label>
            </div>
          </details>
          {editingGoalId ? (
            <button
              className="py-2 text-sm font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground sm:col-span-2"
              onClick={() => {
                setEditingGoalId(null);
                setGoalForm(emptyGoalForm);
              }}
              type="button"
            >
              Cancel editing
            </button>
          ) : null}
          <button
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground sm:col-span-2"
            disabled={pending}
            type="submit"
          >
            {pending
              ? "Calculating..."
              : editingGoalId
                ? "Update and plan"
                : "Create goal and plan"}
          </button>
        </form>
      </section>

      <section className="enter border-t border-border/70 pt-8">
        <h2 className="text-xl font-semibold">Monthly savings allocation</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Up to {formatRupees(portfolio.monthlyBudgetPaise)} is allocated by
          priority, then earliest deadline.
        </p>
        {portfolioRows.length ? (
          <ol className="row-list mt-3">
            {portfolioRows.map(
              (row: SavingsAllocation & { goal: GoalView }, index) => (
                <li
                  className="flex items-center justify-between gap-3 py-3 text-sm"
                  key={row.goalId}
                >
                  <span>
                    {index + 1}. {row.goal.name}
                  </span>
                  <span className="text-right">
                    {formatRupees(row.monthlyAllocatedPaise)}/mo
                    {row.projectedMonths < 600
                      ? ` · ${row.projectedMonths} months`
                      : " · timeline exceeds 600 months"}
                  </span>
                </li>
              ),
            )}
          </ol>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            Add goals to see how monthly savings could be prioritized.
          </p>
        )}
      </section>

      <section className="enter border-t border-border/70 pt-8">
        <h2 className="text-xl font-semibold">Can I afford it?</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Estimate how many days a purchase would delay each goal, using its
          monthly savings amount.
        </p>
        <form
          className="mt-3 flex flex-wrap items-end gap-3"
          onSubmit={calculateAffordability}
        >
          <label className="text-sm font-medium">
            Price (₹)
            <input
              className="mt-1 block w-48 rounded-lg border px-3 py-2 font-normal"
              inputMode="decimal"
              min="0.01"
              onChange={(event) => {
                setAffordabilityInput(event.currentTarget.value);
                setAffordabilityPricePaise(null);
              }}
              placeholder="e.g. 1500"
              required
              step="0.01"
              type="number"
              value={affordabilityInput}
            />
          </label>
          <button
            className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground"
            type="submit"
          >
            Calculate delay
          </button>
        </form>
        {affordabilityError ? (
          <p
            className="mt-2 text-sm text-red-700 dark:text-red-400"
            role="alert"
          >
            {affordabilityError}
          </p>
        ) : null}
        {affordabilityPricePaise ? (
          <ul className="mt-3 divide-y" aria-live="polite">
            {calculateGoalDelays(
              BigInt(affordabilityPricePaise),
              plannableGoals,
              portfolio,
            ).map(({ goalId, funded, delayDays }) => {
              const goal = initialGoals.find(({ id }) => id === goalId)!;
              return (
                <li
                  className="flex justify-between gap-3 py-2 text-sm"
                  key={goal.id}
                >
                  <span>{goal.name}</span>
                  <span className="text-right">
                    {funded
                      ? "Already funded"
                      : delayDays === null
                        ? "No monthly savings amount to estimate"
                        : `About ${delayDays.toString()} days later`}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
      </section>

      <section className="enter border-t border-border/70 pt-8">
        <h2 className="text-xl font-semibold">Savings tips</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {focusGoal
            ? `Small cuts to what you bought more than once in the last 30 days, and how much sooner they get you to ${focusGoal.name}.`
            : "Small cuts to what you buy often, and how much sooner they reach a goal."}
        </p>
        <SavingsTips
          goalName={focusGoal?.name ?? null}
          hiddenCount={hiddenTips.length}
          onHide={(name) =>
            writeHiddenTips(userId, [...hiddenTips, hiddenTipKey(name)])
          }
          onShowHidden={() => writeHiddenTips(userId, [])}
          tips={savingsTips}
        />
        {savingsGapPaise > 0n ? (
          <div className="mt-6">
            <h3 className="font-semibold">Catch up this cycle</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Your goals are behind by {formatRupees(savingsGapPaise)} this
              cycle. Trimming these categories, from your bill shares in the
              last 30 days, would cover it.
            </p>
            {categoryTrimSuggestion.trims.length ? (
              <ul className="mt-3 divide-y border-y text-sm">
                {categoryTrimSuggestion.trims.map((trim) => (
                  <li
                    className="flex justify-between gap-3 py-3"
                    key={trim.categoryName}
                  >
                    <span>Trim {trim.categoryName}</span>
                    <span className="font-medium">
                      {formatRupees(trim.amountPaise)} this cycle
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">
                No categorized spending is available to suggest a trim.
              </p>
            )}
            {categoryTrimSuggestion.remainingGapPaise > 0n ? (
              <p
                className="mt-3 border-l-2 border-warm pl-3 text-sm text-warm-ink"
                role="status"
              >
                The available categorized spending does not cover the full gap;
                {` ${formatRupees(categoryTrimSuggestion.remainingGapPaise)} `}
                remains.
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="enter border-t border-border/70 pt-8">
        <h2 className="text-xl font-semibold">Income and spending cycle</h2>
        <form className="mt-4 grid gap-3 sm:grid-cols-3" onSubmit={saveProfile}>
          <label className="text-sm font-medium">
            Monthly income (₹)
            <input
              className="mt-1.5 block w-full rounded-xl border px-3.5 py-2.5 font-normal"
              min="0"
              onChange={(event) => setIncomeInput(event.currentTarget.value)}
              required
              step="1"
              type="number"
              value={incomeInput}
            />
          </label>
          <label className="text-sm font-medium">
            Cycle day (1–31)
            <input
              className="mt-1.5 block w-full rounded-xl border px-3.5 py-2.5 font-normal"
              max="31"
              min="1"
              onChange={(event) => setCycleDayInput(event.currentTarget.value)}
              required
              step="1"
              type="number"
              value={cycleDayInput}
            />
          </label>
          <button
            className="self-end rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground"
            disabled={pending}
            type="submit"
          >
            Save income
          </button>
        </form>
      </section>

      <section className="enter border-t border-border/70 pt-8">
        <h2 className="text-xl font-semibold">One-off extra income</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Record birthday money, freelance work, tutoring, or other income.
        </p>
        <form
          className="mt-4 grid gap-3 sm:grid-cols-4"
          onSubmit={addExtraIncome}
        >
          <label className="text-sm font-medium sm:col-span-2">
            Source
            <input
              className="mt-1.5 block w-full rounded-xl border px-3.5 py-2.5 font-normal"
              maxLength={120}
              onChange={(event) =>
                setIncomeDescription(event.currentTarget.value)
              }
              required
              value={incomeDescription}
            />
          </label>
          <label className="text-sm font-medium">
            Amount (₹)
            <input
              className="mt-1.5 block w-full rounded-xl border px-3.5 py-2.5 font-normal"
              inputMode="decimal"
              onChange={(event) => setIncomeAmount(event.currentTarget.value)}
              required
              value={incomeAmount}
            />
          </label>
          <label className="text-sm font-medium">
            Received
            <input
              className="mt-1.5 block w-full rounded-xl border px-3.5 py-2.5 font-normal"
              onChange={(event) => setIncomeDate(event.currentTarget.value)}
              required
              type="date"
              value={incomeDate}
            />
          </label>
          <button
            className="py-2 text-sm font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground sm:col-span-4"
            disabled={pending}
            type="submit"
          >
            Record extra income
          </button>
        </form>
        {initialIncomes.length ? (
          <ul className="mt-4 divide-y">
            {initialIncomes.map((entry) => (
              <li
                className="flex items-center justify-between gap-3 py-2 text-sm"
                key={entry.id}
              >
                <span>
                  {entry.description} · {entry.receivedAt}
                </span>
                <span className="flex items-center gap-3">
                  {formatRupees(BigInt(entry.amountPaise))}
                  <button
                    className="text-red-700 dark:text-red-400 underline"
                    disabled={pending}
                    onClick={() => void removeExtraIncome(entry.id)}
                    type="button"
                  >
                    Remove
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            No extra income recorded.
          </p>
        )}
      </section>
    </div>
  );
}
