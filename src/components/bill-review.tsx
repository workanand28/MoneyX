"use client";

import { randomId } from "@/lib/random-id";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatRupees, parseRupees } from "@/lib/money";
import {
  billApiErrorSchema,
  billSaveSchema,
  billUpdateSchema,
  categorizationPreferenceResponseSchema,
  type BillSaveInput,
} from "@/lib/bills/schema";
import {
  enqueueBillEdit,
  registerBackgroundSync,
  saveBillPhoto,
} from "@/lib/bill-photo-db";
import {
  SAVE_TIMEOUT_MS,
  saveNewBill,
  type DuplicateBillMatch,
} from "@/lib/bills/save-client";
import { refreshSessionToken } from "@/lib/session-token";
import { suggestCategoryId, type CategorizationMemory } from "@/lib/categorize";
import type { BillChargeKind, BillDraft } from "@/lib/ocr/parse";
import { validateBillTotals } from "@/lib/ocr/validate";

export type BillReviewCategory = {
  id: string;
  name: string;
  keywords: string[];
  /** One the user made, which they can delete. */
  custom?: boolean;
};

type EditableBillItem = {
  id: number;
  name: string;
  quantity: string;
  unitPrice: string;
  amount: string;
  categoryId: string;
};

type EditableBillCharge = {
  id: number;
  kind: BillChargeKind;
  amount: string;
};

type BillReviewProps = {
  userId: string;
  draft: BillDraft;
  ocrConfidence: number;
  categories: BillReviewCategory[];
  categorizationMemory: CategorizationMemory;
  /** Kept on this device with the bill; null when editing a saved bill. */
  photo: Blob | null;
  editing?: {
    billId: string;
    categoryIds: string[];
    onClose: () => void;
  };
  onCategoryPreferenceSaved?: (
    merchant: string,
    itemName: string,
    categoryId: string | null,
  ) => void;
};

const chargeLabels: Record<BillChargeKind, string> = {
  cgst: "CGST",
  sgst: "SGST",
  igst: "IGST",
  tax: "GST, VAT or other tax",
  service_charge: "Service charge",
  other: "Delivery or other fee",
  discount: "Discount",
  round_off: "Round-off",
};

function formatAmountInput(amountPaise: bigint): string {
  const isNegative = amountPaise < 0n;
  const absoluteAmount = isNegative ? -amountPaise : amountPaise;
  const rupees = absoluteAmount / 100n;
  const paise = (absoluteAmount % 100n).toString().padStart(2, "0");
  return `${isNegative ? "-" : ""}${rupees}.${paise}`;
}

function parseAmountInput(value: string): bigint | null {
  const normalized = value.trim().replace(/^₹\s*/, "");
  if (!/^(?:\d+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(normalized)) {
    return null;
  }
  return parseRupees(normalized);
}

function parseChargeInput(charge: EditableBillCharge): bigint | null {
  const value = charge.amount.trim();
  const isNegative = value.startsWith("-");
  const amount = parseAmountInput(isNegative ? value.slice(1) : value);
  if (amount === null) return null;
  // A discount always reduces the bill, with or without a typed minus sign.
  return isNegative || charge.kind === "discount" ? -amount : amount;
}

function parseQuantityInput(value: string): number | null {
  const quantity = Number(value);
  return Number.isSafeInteger(quantity) && quantity > 0 ? quantity : null;
}

function createEditableItems(
  draft: BillDraft,
  categories: BillReviewCategory[],
  categorizationMemory: CategorizationMemory,
): EditableBillItem[] {
  return draft.items.map((item, index) => ({
    id: index,
    name: item.name,
    quantity: String(item.qty),
    unitPrice: formatAmountInput(item.unitPricePaise),
    amount: formatAmountInput(item.amountPaise),
    categoryId: suggestCategoryId(
      item.name,
      categories,
      categorizationMemory,
      draft.merchant ?? "",
    ),
  }));
}

function getValidatedItemAmount(item: EditableBillItem): bigint | null {
  if (!item.name.trim() || parseQuantityInput(item.quantity) === null) {
    return null;
  }
  if (parseAmountInput(item.unitPrice) === null) return null;
  const amountPaise = parseAmountInput(item.amount);
  return amountPaise;
}

export function BillReview({
  userId,
  draft,
  ocrConfidence,
  categories,
  categorizationMemory,
  photo,
  editing,
  onCategoryPreferenceSaved,
}: BillReviewProps) {
  const router = useRouter();
  const fieldId = useId();
  const nextItemId = useRef(draft.items.length);
  const clientIdRef = useRef<string | null>(null);
  const preferenceRequest = useRef<Promise<void>>(Promise.resolve());
  const [items, setItems] = useState(() =>
    createEditableItems(draft, categories, categorizationMemory).map(
      (item, index) =>
        editing
          ? { ...item, categoryId: editing.categoryIds[index] ?? "" }
          : item,
    ),
  );
  const nextChargeId = useRef(draft.charges.length);
  const [charges, setCharges] = useState<EditableBillCharge[]>(() =>
    draft.charges.map((charge, id) => ({
      id,
      kind: charge.kind,
      amount: formatAmountInput(charge.amountPaise),
    })),
  );
  const [merchantInput, setMerchantInput] = useState(draft.merchant ?? "");
  const [billDateInput, setBillDateInput] = useState(draft.billDate ?? "");
  const [totalInput, setTotalInput] = useState(
    draft.totalPaise === null ? "" : formatAmountInput(draft.totalPaise),
  );
  const [isSaving, setIsSaving] = useState(false);
  const [duplicateMatch, setDuplicateMatch] =
    useState<DuplicateBillMatch | null>(null);
  const [saveError, setSaveError] = useState("");
  const [saveNotice, setSaveNotice] = useState("");
  const [savedOffline, setSavedOffline] = useState(false);
  const [savedBillId, setSavedBillId] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState("");
  const [isSavingPhoto, setIsSavingPhoto] = useState(false);
  const [categoryRuleError, setCategoryRuleError] = useState("");

  const totalPaise = parseAmountInput(totalInput);
  const parsedCharges = charges.flatMap((charge) => {
    const amountPaise = parseChargeInput(charge);
    return amountPaise === null ? [] : [{ kind: charge.kind, amountPaise }];
  });
  const chargesComplete = parsedCharges.length === charges.length;
  const validation = validateBillTotals({
    items: [
      ...items.map((item) => ({ amountPaise: getValidatedItemAmount(item) })),
      ...(chargesComplete ? [] : [{ amountPaise: null }]),
    ],
    charges: parsedCharges,
    totalPaise,
    ocrConfidence,
  });

  function collectItems(): BillSaveInput["items"] | null {
    const collected: BillSaveInput["items"] = [];
    for (const item of items) {
      const qty = parseQuantityInput(item.quantity);
      const unitPricePaise = parseAmountInput(item.unitPrice);
      const amountPaise = parseAmountInput(item.amount);
      if (
        !item.name.trim() ||
        qty === null ||
        unitPricePaise === null ||
        amountPaise === null
      ) {
        return null;
      }
      collected.push({
        name: item.name.trim(),
        qty,
        unitPricePaise: unitPricePaise.toString(),
        amountPaise: amountPaise.toString(),
        categoryId: item.categoryId || null,
      });
    }
    return collected;
  }

  async function saveChanges() {
    if (!editing) return;
    setSaveError("");
    setSaveNotice("");
    setIsSaving(true);
    try {
      const updatedAt = new Date().toISOString();
      const payload = billUpdateSchema.safeParse({
        merchant: merchantInput,
        billDate: billDateInput,
        totalPaise: totalPaise?.toString(),
        items: collectItems() ?? [],
        charges: parsedCharges.map((charge) => ({
          kind: charge.kind,
          amountPaise: charge.amountPaise.toString(),
        })),
      });
      if (!payload.success) {
        setSaveError(
          payload.error.issues[0]?.message ??
            "Complete the bill details to save.",
        );
        return;
      }
      let response: Response;
      try {
        await refreshSessionToken();
        response = await fetch(`/api/bills/${editing.billId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload.data),
          signal: AbortSignal.timeout(SAVE_TIMEOUT_MS),
        });
      } catch {
        await enqueueBillEdit({
          clientId: randomId(),
          billId: editing.billId,
          updatedAt,
          ownerId: userId,
          payload: payload.data,
        });
        await registerBackgroundSync();
        setSaveNotice(
          "Bill edit saved offline; it will sync when you’re back online.",
        );
        setSavedOffline(true);
        return;
      }
      if (!response.ok) {
        const apiError = billApiErrorSchema.safeParse(await response.json());
        setSaveError(
          apiError.success
            ? apiError.data.error.message
            : `Could not save this bill (HTTP ${response.status}).`,
        );
        return;
      }
      router.refresh();
      editing.onClose();
    } catch (cause) {
      setSaveError(
        cause instanceof Error ? cause.message : "Could not save this bill.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function saveBill(confirmDuplicate = false) {
    setSaveError("");
    setSaveNotice("");
    setIsSaving(true);

    try {
      const saveItems = collectItems();
      if (!saveItems) {
        setSaveError("Complete every item before saving.");
        return;
      }
      if (clientIdRef.current === null) {
        clientIdRef.current = randomId();
      }
      const payload = billSaveSchema.safeParse({
        clientId: clientIdRef.current,
        merchant: merchantInput,
        billDate: billDateInput,
        source: "photo",
        totalPaise: totalPaise?.toString(),
        ocrConfidence: validation.confidenceScore,
        items: saveItems,
        charges: parsedCharges.map((charge) => ({
          kind: charge.kind,
          amountPaise: charge.amountPaise.toString(),
        })),
        ...(confirmDuplicate ? { confirmDuplicate: true } : {}),
      });
      if (!payload.success) {
        setSaveError(
          payload.error.issues[0]?.message ??
            "Complete the bill details to save.",
        );
        return;
      }
      if (!validation.isBalanced) {
        setSaveError("Resolve the total mismatch before saving.");
        return;
      }

      const result = await saveNewBill(payload.data, userId, photo);
      if (result.status === "queued") {
        setSavedOffline(true);
        setSaveNotice(
          "Bill saved offline; it will sync when you’re back online.",
        );
        return;
      }
      if (result.status === "duplicate") {
        setDuplicateMatch(result.match);
        return;
      }
      if (result.status === "error") {
        setSaveError(result.message);
        return;
      }

      setSavedBillId(result.id);
      setDuplicateMatch(null);
      try {
        if (photo) await saveBillPhoto(result.id, photo);
      } catch (cause) {
        setPhotoError(
          cause instanceof Error
            ? cause.message
            : "The photo could not be stored on this device.",
        );
        router.refresh();
        return;
      }
      router.refresh();
    } catch (cause) {
      setSaveError(
        cause instanceof Error ? cause.message : "Could not save this bill.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function retryPhotoStorage() {
    if (!savedBillId || !photo) return;
    setIsSavingPhoto(true);
    setPhotoError("");
    try {
      await saveBillPhoto(savedBillId, photo);
      router.refresh();
    } catch (cause) {
      setPhotoError(
        cause instanceof Error
          ? cause.message
          : "The photo could not be stored on this device.",
      );
    } finally {
      setIsSavingPhoto(false);
    }
  }

  function updateItem(
    id: number,
    field: "name" | "quantity" | "unitPrice" | "amount" | "categoryId",
    value: string,
  ) {
    setItems((currentItems) =>
      currentItems.map((item) => {
        if (item.id !== id) return item;
        const updatedItem = { ...item, [field]: value };
        if (field === "quantity" || field === "unitPrice") {
          const quantity = parseQuantityInput(updatedItem.quantity);
          const unitPricePaise = parseAmountInput(updatedItem.unitPrice);
          if (quantity !== null && unitPricePaise !== null) {
            updatedItem.amount = formatAmountInput(
              unitPricePaise * BigInt(quantity),
            );
          }
        }
        return updatedItem;
      }),
    );
  }

  async function rememberCategory(itemName: string, categoryId: string) {
    const trimmedItemName = itemName.trim();
    if (!trimmedItemName) return;

    const previousRequest = preferenceRequest.current;
    const request = (async () => {
      await previousRequest.catch(() => undefined);
      const response = await fetch("/api/categorization", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          merchant: merchantInput,
          itemName: trimmedItemName,
          categoryId: categoryId || null,
        }),
      });

      let responseBody: unknown;
      try {
        responseBody = await response.json();
      } catch {
        throw new Error("The server returned an unreadable category response.");
      }

      if (!response.ok) {
        const apiError = billApiErrorSchema.safeParse(responseBody);
        throw new Error(
          apiError.success
            ? apiError.data.error.message
            : `Could not remember this category (HTTP ${response.status}).`,
        );
      }
      if (
        !categorizationPreferenceResponseSchema.safeParse(responseBody).success
      ) {
        throw new Error("The server returned an invalid category response.");
      }
    })();

    preferenceRequest.current = request;
    try {
      await request;
      onCategoryPreferenceSaved?.(
        merchantInput,
        trimmedItemName,
        categoryId || null,
      );
      if (preferenceRequest.current === request) {
        setCategoryRuleError("");
      }
    } catch (cause) {
      if (preferenceRequest.current === request) {
        setCategoryRuleError(
          cause instanceof Error
            ? cause.message
            : "Could not remember this category.",
        );
      }
    }
  }

  function changeItemCategory(item: EditableBillItem, categoryId: string) {
    updateItem(item.id, "categoryId", categoryId);
    void rememberCategory(item.name, categoryId);
  }

  function addItem() {
    const id = nextItemId.current;
    nextItemId.current += 1;
    setItems((currentItems) => [
      ...currentItems,
      {
        id,
        name: "",
        quantity: "1",
        unitPrice: "0.00",
        amount: "0.00",
        categoryId: "",
      },
    ]);
  }

  function updateCharge(id: number, changes: Partial<EditableBillCharge>) {
    setCharges((current) =>
      current.map((charge) =>
        charge.id === id ? { ...charge, ...changes } : charge,
      ),
    );
  }

  function addCharge() {
    const id = nextChargeId.current;
    nextChargeId.current += 1;
    setCharges((current) => [...current, { id, kind: "cgst", amount: "0.00" }]);
  }

  /** Adds what the photo did not give us, for the user to rename or correct. */
  function addDifference(differencePaise: bigint) {
    if (differencePaise < 0n) {
      const id = nextChargeId.current;
      nextChargeId.current += 1;
      setCharges((current) => [
        ...current,
        {
          id,
          kind: "discount",
          amount: formatAmountInput(-differencePaise),
        },
      ]);
      return;
    }
    const id = nextItemId.current;
    nextItemId.current += 1;
    const amount = formatAmountInput(differencePaise);
    setItems((current) => [
      ...current,
      {
        id,
        name: "Unread item",
        quantity: "1",
        unitPrice: amount,
        amount,
        categoryId: "",
      },
    ]);
  }

  function getMismatchMessage(): string {
    if (totalPaise === null) {
      return "Add the bill total to check whether the items and charges add up.";
    }
    if (!chargesComplete) {
      return "Enter a valid amount for every charge to check the total.";
    }
    if (validation.calculatedTotalPaise === null) {
      return "Complete each item's name, quantity, unit price, and amount to check the total.";
    }
    const difference = validation.differencePaise;
    if (difference === null) {
      return "Check the bill total and item amounts to validate this draft.";
    }
    const absoluteDifference = difference < 0n ? -difference : difference;
    const direction = difference > 0n ? "below" : "above";
    return `Items and charges are ${formatRupees(absoluteDifference)} ${direction} the bill total.`;
  }

  return (
    <section
      aria-label={editing ? "Edit bill" : "Review bill"}
      className="mt-5 border-t pt-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">
            {editing ? "Edit bill" : "Review bill"}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {draft.merchant ?? "Merchant not detected"}
            {draft.billDate ? ` · ${draft.billDate}` : ""}
          </p>
        </div>
        {editing ? null : (
          <div className="min-w-36" aria-label="OCR confidence score">
            <div className="flex justify-between gap-2 text-xs text-muted-foreground">
              <span>OCR confidence</span>
              <span className="font-medium tabular-nums">
                {validation.confidenceScore}%
              </span>
            </div>
            <progress
              aria-label="OCR confidence"
              className="mt-1 w-full accent-black"
              max={100}
              value={validation.confidenceScore}
            />
          </div>
        )}
      </div>

      {draft.gstin ? (
        <p
          className={`mt-3 text-sm ${draft.gstinValid ? "text-muted-foreground" : "text-amber-800 dark:text-amber-300"}`}
        >
          GSTIN {draft.gstin} ·{" "}
          {draft.gstinValid ? "format looks valid" : "check this GSTIN"}
        </p>
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label
          className="text-sm font-medium"
          htmlFor={`${fieldId}-bill-merchant`}
        >
          Merchant
          <input
            id={`${fieldId}-bill-merchant`}
            className="mt-1.5 block w-full rounded-xl border px-3.5 py-2.5 font-normal"
            maxLength={200}
            onChange={(event) => setMerchantInput(event.currentTarget.value)}
            required
            value={merchantInput}
          />
        </label>
        <label className="text-sm font-medium" htmlFor={`${fieldId}-bill-date`}>
          Bill date
          <input
            id={`${fieldId}-bill-date`}
            className="mt-1.5 block w-full rounded-xl border px-3.5 py-2.5 font-normal"
            onChange={(event) => setBillDateInput(event.currentTarget.value)}
            required
            type="date"
            value={billDateInput}
          />
        </label>
      </div>

      <div className="relative mt-5 overflow-x-auto">
        <table className="w-full min-w-[690px] border-collapse text-left text-sm">
          <caption className="sr-only">Editable bill items</caption>
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th className="pb-2 pr-2 font-medium" scope="col">
                Item
              </th>
              <th className="w-20 pb-2 pr-2 font-medium" scope="col">
                Qty
              </th>
              <th className="w-28 pb-2 pr-2 font-medium" scope="col">
                Unit price (₹)
              </th>
              <th className="w-28 pb-2 pr-2 font-medium" scope="col">
                Amount (₹)
              </th>
              <th className="w-36 pb-2 pr-2 font-medium" scope="col">
                Category
              </th>
              <th className="w-20 pb-2 font-medium" scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => (
              <tr className="border-b last:border-0" key={item.id}>
                <td className="py-2 pr-2">
                  <input
                    aria-label={`Item ${index + 1} name`}
                    className="w-full rounded-lg border px-2 py-1.5"
                    onChange={(event) =>
                      updateItem(item.id, "name", event.currentTarget.value)
                    }
                    value={item.name}
                  />
                </td>
                <td className="py-2 pr-2">
                  <input
                    aria-label={`Item ${index + 1} quantity`}
                    className="w-full rounded-lg border px-2 py-1.5"
                    inputMode="numeric"
                    onChange={(event) =>
                      updateItem(item.id, "quantity", event.currentTarget.value)
                    }
                    value={item.quantity}
                  />
                </td>
                <td className="py-2 pr-2">
                  <input
                    aria-label={`Item ${index + 1} unit price`}
                    className="w-full rounded-lg border px-2 py-1.5"
                    inputMode="decimal"
                    onChange={(event) =>
                      updateItem(
                        item.id,
                        "unitPrice",
                        event.currentTarget.value,
                      )
                    }
                    value={item.unitPrice}
                  />
                </td>
                <td className="py-2 pr-2">
                  <input
                    aria-label={`Item ${index + 1} amount`}
                    className="w-full rounded-lg border px-2 py-1.5"
                    inputMode="decimal"
                    onChange={(event) =>
                      updateItem(item.id, "amount", event.currentTarget.value)
                    }
                    value={item.amount}
                  />
                </td>
                <td className="py-2 pr-2">
                  <select
                    aria-label={`Item ${index + 1} category`}
                    className="max-w-36 rounded-full border bg-card px-2.5 py-1.5 text-xs"
                    onChange={(event) =>
                      changeItemCategory(item, event.currentTarget.value)
                    }
                    value={item.categoryId}
                  >
                    <option value="">Uncategorized</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="py-2 text-right">
                  <button
                    aria-label={`Delete ${item.name || `item ${index + 1}`}`}
                    className="rounded-lg px-2 py-1.5 text-xs text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                    onClick={() =>
                      setItems((currentItems) =>
                        currentItems.filter(
                          (currentItem) => currentItem.id !== item.id,
                        ),
                      )
                    }
                    type="button"
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {categoryRuleError ? (
        <p className="mt-2 text-sm text-red-600 dark:text-red-400" role="alert">
          {categoryRuleError}
        </p>
      ) : null}

      <button
        className="mt-3 py-2 text-sm font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground"
        onClick={addItem}
        type="button"
      >
        Add item
      </button>

      <div className="mt-5 grid gap-4 border-t pt-4 sm:grid-cols-2">
        <div>
          <h4 className="text-sm font-semibold">Charges</h4>
          {charges.length ? (
            <ul className="mt-2 space-y-2 text-sm">
              {charges.map((charge, index) => (
                <li className="flex items-center gap-2" key={charge.id}>
                  <select
                    aria-label={`Charge ${index + 1} type`}
                    className="min-w-0 flex-1 rounded-lg border bg-card px-2 py-1.5"
                    onChange={(event) =>
                      updateCharge(charge.id, {
                        kind: event.currentTarget.value as BillChargeKind,
                      })
                    }
                    value={charge.kind}
                  >
                    {Object.entries(chargeLabels).map(([kind, label]) => (
                      <option key={kind} value={kind}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-invalid={parseChargeInput(charge) === null}
                    aria-label={`Charge ${index + 1} amount`}
                    className="w-24 rounded-lg border px-2 py-1.5 tabular-nums"
                    onChange={(event) =>
                      updateCharge(charge.id, {
                        amount: event.currentTarget.value,
                      })
                    }
                    value={charge.amount}
                  />
                  <button
                    aria-label={`Delete charge ${index + 1}`}
                    className="rounded-lg px-2 py-1.5 text-xs text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                    onClick={() =>
                      setCharges((current) =>
                        current.filter(({ id }) => id !== charge.id),
                      )
                    }
                    type="button"
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">
              No charges detected.
            </p>
          )}
          <button
            className="mt-3 py-2 text-sm font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground"
            onClick={addCharge}
            type="button"
          >
            Add charge
          </button>
        </div>
        <div className="space-y-3">
          <label
            className="block text-sm font-semibold"
            htmlFor={`${fieldId}-bill-total`}
          >
            Bill total (₹)
            <input
              id={`${fieldId}-bill-total`}
              aria-invalid={totalPaise === null}
              className="mt-1.5 block w-full rounded-xl border px-3.5 py-2.5 font-normal"
              inputMode="decimal"
              onChange={(event) => setTotalInput(event.currentTarget.value)}
              value={totalInput}
            />
          </label>
          <p className="flex justify-between gap-3 text-sm">
            <span>Items + charges</span>
            <span className="font-semibold tabular-nums">
              {validation.calculatedTotalPaise === null
                ? "Complete item fields"
                : formatRupees(validation.calculatedTotalPaise)}
            </span>
          </p>
        </div>
      </div>

      {validation.isBalanced ? (
        <p
          className="mt-4 rounded-xl bg-green-50 dark:bg-green-950/40 p-3 border-l-2 border-ink pl-3 text-sm text-ink"
          role="status"
        >
          Items and charges match the bill total within ₹1.
        </p>
      ) : (
        <div className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
          <p role="alert">{getMismatchMessage()}</p>
          {validation.differencePaise !== null &&
          validation.calculatedTotalPaise !== null &&
          chargesComplete ? (
            <>
              <p className="mt-2">
                Check the bill. If the photo missed something, fix the rows
                above or:
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  className="py-1.5 font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground"
                  onClick={() =>
                    addDifference(validation.differencePaise ?? 0n)
                  }
                  type="button"
                >
                  {validation.differencePaise > 0n
                    ? `Add ${formatRupees(validation.differencePaise)} as an item`
                    : `Add ${formatRupees(-validation.differencePaise)} as a discount`}
                </button>
                {validation.calculatedTotalPaise > 0n ? (
                  <button
                    className="py-1.5 font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground"
                    onClick={() =>
                      setTotalInput(
                        formatAmountInput(
                          validation.calculatedTotalPaise ?? 0n,
                        ),
                      )
                    }
                    type="button"
                  >
                    Use {formatRupees(validation.calculatedTotalPaise)} as the
                    total
                  </button>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      )}

      {items.length === 0 ? (
        <p className="mt-3 border-l-2 border-warm pl-3 text-sm text-warm-ink">
          Add at least one item to save this bill.
        </p>
      ) : null}
      {saveError ? (
        <p className="mt-3 text-sm text-red-700 dark:text-red-400" role="alert">
          {saveError}
        </p>
      ) : null}
      {saveNotice ? (
        <p
          className="mt-3 border-l-2 border-ink pl-3 text-sm text-ink"
          role="status"
        >
          {saveNotice}
        </p>
      ) : null}
      {duplicateMatch ? (
        <div
          className="mt-3 text-sm border-l-2 border-amber-500 py-1 pl-3 text-amber-900 dark:text-amber-200"
          role="alert"
        >
          <p>
            Possible duplicate: {duplicateMatch.merchant} on{" "}
            {duplicateMatch.billDate},{" "}
            {formatRupees(BigInt(duplicateMatch.totalPaise))}.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className="rounded-lg bg-amber-900 px-3 py-2 font-medium text-white disabled:opacity-50"
              disabled={isSaving}
              onClick={() => void saveBill(true)}
              type="button"
            >
              Save anyway
            </button>
            <button
              className="py-2 font-medium underline decoration-current/40 underline-offset-4 hover:decoration-current"
              onClick={() => setDuplicateMatch(null)}
              type="button"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {photoError ? (
        <div
          className="mt-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 p-3 text-sm text-amber-950"
          role="alert"
        >
          <p>
            Bill saved, but its photo could not be stored on this device:{" "}
            {photoError}
          </p>
          <button
            className="mt-2 py-2 font-medium underline decoration-current/40 underline-offset-4 hover:decoration-current"
            disabled={isSavingPhoto}
            onClick={() => void retryPhotoStorage()}
            type="button"
          >
            {isSavingPhoto ? "Saving photo..." : "Retry photo storage"}
          </button>
        </div>
      ) : null}
      {savedBillId && !photoError ? (
        <p
          className="mt-3 border-l-2 border-ink pl-3 text-sm text-ink"
          role="status"
        >
          Bill saved. Its photo is stored only on this device.
        </p>
      ) : null}
      <button
        className="mt-4 rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
        disabled={
          isSaving ||
          savedBillId !== null ||
          savedOffline ||
          !validation.isBalanced ||
          !merchantInput.trim() ||
          !billDateInput ||
          items.length === 0
        }
        onClick={() => void (editing ? saveChanges() : saveBill())}
        type="button"
      >
        {isSaving
          ? "Saving bill..."
          : savedOffline
            ? "Saved offline"
            : editing
              ? "Save changes"
              : savedBillId
                ? "Bill saved"
                : "Save bill"}
      </button>
      {editing ? (
        <button
          className="ml-2 mt-4 py-2.5 text-sm font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground"
          onClick={editing.onClose}
          type="button"
        >
          Cancel
        </button>
      ) : null}
    </section>
  );
}
