"use client";

import { randomId } from "@/lib/random-id";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import type { BillReviewCategory } from "@/components/bill-review";
import { saveNewBill, type DuplicateBillMatch } from "@/lib/bills/save-client";
import { billSaveSchema } from "@/lib/bills/schema";
import { suggestCategoryId, type CategorizationMemory } from "@/lib/categorize";
import { getKolkataDate } from "@/lib/cycle";
import { formatRupees, parseRupees, type Paise } from "@/lib/money";
import {
  recordExpenseUse,
  type ExpenseHistoryEntry,
} from "@/lib/expense-suggestions";
import { CategorySelect } from "./category-select";
import { ExpenseNameInput } from "./expense-name-input";

function readAmount(value: string): Paise | null {
  try {
    const amount = parseRupees(value);
    return amount > 0n ? amount : null;
  } catch {
    return null;
  }
}

export function ManualExpense({
  categories,
  categorizationMemory,
  expenseHistory,
  userId,
}: {
  categories: BillReviewCategory[];
  categorizationMemory: CategorizationMemory;
  expenseHistory: ExpenseHistoryEntry[];
  userId: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState("");
  // null until the user picks one, so the suggestion can follow the name.
  const [pickedCategory, setPickedCategory] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [duplicate, setDuplicate] = useState<DuplicateBillMatch | null>(null);
  // Grows as expenses are saved, so one saved offline is suggested at once.
  const [history, setHistory] = useState(expenseHistory);
  const clientId = useRef<string | null>(null);

  const categoryId =
    pickedCategory ??
    suggestCategoryId(name, categories, categorizationMemory, name);

  // A changed expense is a new one, not a retry of the last attempt.
  function edited() {
    clientId.current = null;
    setDuplicate(null);
    setError("");
    setNotice("");
  }

  async function save(confirmDuplicate = false) {
    const amountPaise = readAmount(amount);
    if (!name.trim()) return setError("Enter what you spent on.");
    if (amountPaise === null) return setError("Enter an amount above ₹0.");
    clientId.current ??= randomId();
    const payload = billSaveSchema.safeParse({
      clientId: clientId.current,
      merchant: name,
      billDate: date,
      source: "manual",
      totalPaise: amountPaise.toString(),
      ocrConfidence: null,
      items: [
        {
          name: name.trim(),
          qty: 1,
          unitPricePaise: amountPaise.toString(),
          amountPaise: amountPaise.toString(),
          categoryId: categoryId || null,
        },
      ],
      charges: [],
      ...(confirmDuplicate ? { confirmDuplicate: true } : {}),
    });
    if (!payload.success) return setError("Check the name, amount and date.");

    setPending(true);
    setError("");
    setNotice("");
    try {
      const result = await saveNewBill(payload.data, userId);
      if (result.status === "duplicate") return setDuplicate(result.match);
      if (result.status === "error") return setError(result.message);
      setNotice(
        result.status === "queued"
          ? `${name.trim()} saved offline; it will sync when you’re back online.`
          : `${name.trim()} · ${formatRupees(amountPaise)} added.`,
      );
      clientId.current = null;
      setDuplicate(null);
      setHistory((current) => recordExpenseUse(current, name, date));
      setName("");
      setAmount("");
      setPickedCategory(null);
      // Refreshing without a network would reload the page instead.
      if (result.status === "saved") router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save this expense.",
      );
    } finally {
      setPending(false);
    }
  }

  if (!open) {
    return (
      <button
        className="pressable mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-secondary px-5 text-sm font-semibold text-secondary-foreground hover:bg-muted"
        onClick={() => {
          setDate(getKolkataDate(new Date()));
          setOpen(true);
        }}
        type="button"
      >
        <Plus aria-hidden="true" size={18} />
        Add expense manually
      </button>
    );
  }

  const field = "mt-1 block w-full rounded-lg border bg-card px-3 py-2";
  return (
    <section aria-label="Add expense" className="mt-3 border-t pt-6">
      <h2 className="text-xl font-semibold">Add an expense</h2>
      <form
        className="mt-4 grid gap-3 sm:grid-cols-2"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void save();
        }}
      >
        <ExpenseNameInput
          className={field}
          history={history}
          label="What was it for?"
          onChange={(value) => {
            setName(value);
            edited();
          }}
          placeholder="Cold drink"
          value={name}
        />
        <label className="text-sm font-medium">
          Amount (₹)
          <input
            className={field}
            inputMode="decimal"
            onChange={(event) => {
              setAmount(event.currentTarget.value);
              edited();
            }}
            placeholder="40"
            required
            value={amount}
          />
        </label>
        <label className="text-sm font-medium">
          Date
          <input
            className={field}
            onChange={(event) => {
              setDate(event.currentTarget.value);
              edited();
            }}
            required
            type="date"
            value={date}
          />
        </label>
        <CategorySelect
          categories={categories}
          className={field}
          onChange={(id) => {
            setPickedCategory(id);
            edited();
          }}
          value={categoryId}
        />
        {error ? (
          <p
            className="text-sm text-red-700 sm:col-span-2 dark:text-red-400"
            role="alert"
          >
            {error}
          </p>
        ) : null}
        {notice ? (
          <p
            className="text-sm text-green-800 sm:col-span-2 dark:text-green-400"
            role="status"
          >
            {notice}
          </p>
        ) : null}
        {duplicate ? (
          <p
            className="text-sm text-amber-900 sm:col-span-2 dark:text-amber-300"
            role="alert"
          >
            You already have {duplicate.merchant} on {duplicate.billDate} for{" "}
            {formatRupees(BigInt(duplicate.totalPaise))}.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          {duplicate ? (
            <button
              className="rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50"
              disabled={pending}
              onClick={() => void save(true)}
              type="button"
            >
              Add anyway
            </button>
          ) : (
            <button
              className="rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50"
              disabled={pending}
              type="submit"
            >
              {pending ? "Saving..." : "Save expense"}
            </button>
          )}
          <button
            className="py-2.5 text-sm font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground"
            onClick={() => {
              edited();
              setOpen(false);
            }}
            type="button"
          >
            Close
          </button>
        </div>
      </form>
    </section>
  );
}
