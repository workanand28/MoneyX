"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatRupees } from "@/lib/money";
import { getBillCycleRange } from "@/lib/cycle";
import { deleteBillPhoto } from "@/lib/bill-photo-db";
import { billApiErrorSchema } from "@/lib/bills/schema";
import type { SerializedBill } from "@/lib/bills/serialize";
import type { BillChargeKind } from "@/lib/ocr/parse";
import type { BillReviewCategory } from "@/components/bill-review";
import { BillReview } from "@/components/lazy-bill-review";
import { Search } from "lucide-react";
import { Amount } from "./amount";
import { EmptyState } from "./empty-state";

export type SavedBillListItem = SerializedBill & {
  /** Your own share; 0 when the bill is entirely someone else's. */
  sharePaise: string;
  /** Who paid, or null when you did. */
  paidBy: string | null;
};

type BillListProps = {
  bills: SavedBillListItem[];
  categories: BillReviewCategory[];
  cycleDay: number;
  userId: string;
};

const noMemory = { merchantCategories: {}, itemCategories: {} };

function toDraft(bill: SavedBillListItem) {
  return {
    merchant: bill.merchant,
    billDate: bill.billDate,
    items: bill.items.map((item) => ({
      name: item.name,
      qty: item.qty,
      unitPricePaise: BigInt(item.unitPricePaise),
      amountPaise: BigInt(item.amountPaise),
    })),
    charges: bill.charges.map((charge) => ({
      kind: charge.kind as BillChargeKind,
      amountPaise: BigInt(charge.amountPaise),
    })),
    totalPaise: BigInt(bill.totalPaise),
    gstin: null,
    gstinValid: null,
  };
}

const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function BillList({
  bills,
  categories,
  cycleDay,
  userId,
}: BillListProps) {
  const router = useRouter();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [merchantSearch, setMerchantSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");

  async function deleteBill(bill: SavedBillListItem) {
    if (
      !window.confirm(`Delete the ${bill.merchant} bill? This can't be undone.`)
    ) {
      return;
    }
    setError("");
    setDeletingId(bill.id);
    try {
      const response = await fetch(`/api/bills/${bill.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const body = billApiErrorSchema.safeParse(await response.json());
        throw new Error(
          body.success ? body.data.error.message : "Could not delete the bill.",
        );
      }
      // The bill is gone either way; a leftover local photo is harmless.
      await deleteBillPhoto(bill.id).catch(() => undefined);
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not delete the bill.",
      );
    } finally {
      setDeletingId(null);
    }
  }

  const normalizedSearch = merchantSearch.trim().toLocaleLowerCase();
  const filteredBills = bills.filter((bill) => {
    const matchesMerchant = bill.merchant
      .toLocaleLowerCase()
      .includes(normalizedSearch);
    const matchesCategory =
      !categoryFilter ||
      bill.items.some((item) => item.category?.id === categoryFilter);
    return matchesMerchant && matchesCategory;
  });
  const groups = new Map<
    string,
    { label: string; bills: SavedBillListItem[] }
  >();

  // From every bill, so filtering never changes what a cycle cost you.
  const cycleSpend = new Map<string, bigint>();
  for (const bill of bills) {
    const { key } = getBillCycleRange(bill.billDate, cycleDay);
    cycleSpend.set(key, (cycleSpend.get(key) ?? 0n) + BigInt(bill.sharePaise));
  }

  for (const bill of filteredBills) {
    const cycle = getBillCycleRange(bill.billDate, cycleDay);
    const group = groups.get(cycle.key);
    if (group) {
      group.bills.push(bill);
    } else {
      groups.set(cycle.key, { label: cycle.label, bills: [bill] });
    }
  }

  const orderedGroups = [...groups.entries()].sort(([first], [second]) =>
    second.localeCompare(first),
  );

  return (
    <section aria-label="Saved bills" className="mt-12">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-heading text-2xl font-semibold">Saved bills</h2>
        {bills.length ? (
          <p className="text-sm text-muted-foreground tabular-nums">
            {filteredBills.length === bills.length
              ? `${bills.length} ${bills.length === 1 ? "bill" : "bills"}`
              : `${filteredBills.length} of ${bills.length}`}
          </p>
        ) : null}
      </div>
      {/* Without bills these only look like entry fields. */}
      {bills.length ? (
        <div className="mt-4 flex gap-2">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Search saved bills</span>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted-foreground"
              size={16}
            />
            <input
              className="block h-11 w-full rounded-full border border-transparent bg-secondary pr-4 pl-10 text-sm"
              onChange={(event) => setMerchantSearch(event.currentTarget.value)}
              placeholder="Search bills"
              type="search"
              value={merchantSearch}
            />
          </label>
          <label className="w-[40%] shrink-0 sm:w-48">
            <span className="sr-only">Category</span>
            <select
              className="block h-11 w-full rounded-full border border-transparent bg-secondary px-4 text-sm"
              onChange={(event) => setCategoryFilter(event.currentTarget.value)}
              value={categoryFilter}
            >
              <option value="">All categories</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}

      {error ? (
        <p
          className="mt-4 border-l-2 border-destructive pl-3 text-sm text-destructive"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      {filteredBills.length === 0 ? (
        <EmptyState kind={bills.length === 0 ? "bills" : "search"}>
          {bills.length === 0
            ? "No bills saved yet. Capture one or add an expense above."
            : "No bills match your search and category filter."}
        </EmptyState>
      ) : (
        <div className="mt-6 space-y-10">
          {orderedGroups.map(([cycleKey, group]) => (
            <section
              aria-label={`Cycle ${group.label}`}
              className="enter"
              key={cycleKey}
            >
              <div className="flex items-end justify-between gap-3 border-b pb-3">
                <h3 className="section-label">{group.label}</h3>
                <p className="flex items-baseline gap-2 text-xs text-muted-foreground">
                  True Spend{" "}
                  <Amount
                    className="display-number text-xl text-foreground"
                    paise={cycleSpend.get(cycleKey) ?? 0n}
                  />
                </p>
              </div>
              <ul className="row-list">
                {group.bills.map((bill) => {
                  const itemCategories = new Map<string, string>();
                  for (const item of bill.items) {
                    if (item.category) {
                      itemCategories.set(item.category.id, item.category.name);
                    }
                  }
                  // One line of what was bought, unless it only repeats the
                  // merchant, as a hand-entered expense does.
                  const itemSummary = bill.items
                    .filter(
                      ({ name }) =>
                        bill.items.length > 1 ||
                        name.trim().toLocaleLowerCase() !==
                          bill.merchant.trim().toLocaleLowerCase(),
                    )
                    .map(({ name, qty }) =>
                      qty > 1 ? `${name} × ${qty}` : name,
                    )
                    .join(", ");
                  const editable = !bill.paidBy && !bill.splitGroupId;
                  const editing = editingId === bill.id;

                  return (
                    <li className="py-4" key={bill.id}>
                      <div className="flex items-center gap-3">
                        <span
                          aria-hidden="true"
                          className={`grid size-10 shrink-0 place-items-center rounded-full font-heading text-[0.95rem] leading-none font-semibold ${bill.merchant.length % 2 ? "bg-warm-soft text-warm-ink" : "bg-wash text-ink"}`}
                        >
                          {bill.merchant.trim().charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0 flex-1">
                          <h4 className="truncate font-semibold">
                            {bill.merchant}
                          </h4>
                          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                            <time className="shrink-0" dateTime={bill.billDate}>
                              {dateFormatter.format(
                                new Date(`${bill.billDate}T00:00:00.000Z`),
                              )}
                            </time>
                            {itemCategories.size ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">
                                  {[...itemCategories.values()].join(", ")}
                                </span>
                              </>
                            ) : null}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <Amount
                            className="display-number text-lg"
                            paise={BigInt(bill.totalPaise)}
                          />
                          {bill.splitGroupId ? (
                            <p className="text-xs text-muted-foreground">
                              Your share {formatRupees(BigInt(bill.sharePaise))}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      {itemSummary ||
                      bill.paidBy ||
                      bill.splitGroupId ||
                      editable ? (
                        <div className="mt-1 ml-13">
                          <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground empty:hidden">
                            {itemSummary}
                            {bill.paidBy ? (
                              <span className="block">
                                Paid by {bill.paidBy} and split with you.
                              </span>
                            ) : bill.splitGroupId ? (
                              <span className="block">
                                Split with a group. Edit or delete it from
                                Groups.
                              </span>
                            ) : null}
                          </p>
                          {editable && !editing ? (
                            <div className="mt-1 -ml-2.5 flex">
                              <button
                                aria-label={`Edit ${bill.merchant}`}
                                className="pressable rounded-full px-2.5 py-1 text-xs font-semibold text-foreground/80 hover:bg-secondary hover:text-foreground"
                                onClick={() => setEditingId(bill.id)}
                                type="button"
                              >
                                Edit
                              </button>
                              <button
                                aria-label={`Delete ${bill.merchant}`}
                                className="pressable rounded-full px-2.5 py-1 text-xs font-semibold text-destructive hover:bg-destructive/10"
                                disabled={deletingId === bill.id}
                                onClick={() => void deleteBill(bill)}
                                type="button"
                              >
                                Delete
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                      {editing ? (
                        <BillReview
                          categories={categories}
                          categorizationMemory={noMemory}
                          draft={toDraft(bill)}
                          userId={userId}
                          editing={{
                            billId: bill.id,
                            categoryIds: bill.items.map(
                              ({ category }) => category?.id ?? "",
                            ),
                            onClose: () => setEditingId(null),
                          }}
                          ocrConfidence={bill.ocrConfidence ?? 0}
                          photo={null}
                        />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
