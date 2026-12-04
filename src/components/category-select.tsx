"use client";

import { useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { BillReviewCategory } from "@/components/bill-review";
import { createCategory } from "@/lib/categories-client";

const NEW_CATEGORY = "__new__";

/**
 * The category dropdown, with "+ New category…" at the end: picking it opens
 * a name field, and the new category is selected as soon as it is saved.
 */
export function CategorySelect({
  categories,
  className,
  onChange,
  value,
}: {
  categories: BillReviewCategory[];
  className: string;
  onChange: (categoryId: string) => void;
  value: string;
}) {
  const router = useRouter();
  const inputId = useId();
  // Made here and listed at once, until the refreshed page brings them too.
  const [added, setAdded] = useState<BillReviewCategory[]>([]);
  const [addedFor, setAddedFor] = useState(categories);
  if (addedFor !== categories) {
    setAddedFor(categories);
    setAdded([]);
  }
  const options = useMemo(
    () =>
      [
        ...categories,
        ...added.filter(({ id }) => !categories.some((c) => c.id === id)),
      ].sort((a, b) => a.name.localeCompare(b.name, "en-IN")),
    [categories, added],
  );

  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  function cancel() {
    setCreating(false);
    setName("");
    setMessage("");
  }

  async function add() {
    if (!name.trim()) return setMessage("Enter a name for the category.");
    setPending(true);
    setMessage("");
    const result = await createCategory(name);
    setPending(false);
    if (!result.ok) return setMessage(result.message);
    setAdded((current) => [...current, result.category]);
    onChange(result.category.id);
    setCreating(false);
    setName("");
    // Every other category list on the page picks it up.
    if (!result.existed) router.refresh();
  }

  return (
    <div className="text-sm font-medium">
      <label>
        Category
        <select
          className={className}
          onChange={(event) => {
            const next = event.currentTarget.value;
            if (next === NEW_CATEGORY) {
              setCreating(true);
              setMessage("");
              return;
            }
            onChange(next);
          }}
          value={value}
        >
          <option value="">Uncategorized</option>
          {options.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
          <option value={NEW_CATEGORY}>+ New category…</option>
        </select>
      </label>
      {creating ? (
        <div className="mt-2 flex gap-2">
          <label className="sr-only" htmlFor={inputId}>
            New category name
          </label>
          <input
            autoFocus
            className="block min-w-0 flex-1 rounded-lg border bg-card px-3 py-2 font-normal"
            id={inputId}
            maxLength={40}
            onChange={(event) => setName(event.currentTarget.value)}
            onKeyDown={(event) => {
              // Inside the expense form: Enter adds the category, not the expense.
              if (event.key === "Enter") {
                event.preventDefault();
                void add();
              } else if (event.key === "Escape") {
                event.preventDefault();
                cancel();
              }
            }}
            placeholder="New category, e.g. Pet care"
            value={name}
          />
          <button
            className="rounded-xl bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
            disabled={pending}
            onClick={() => void add()}
            type="button"
          >
            {pending ? "Adding…" : "Add"}
          </button>
          <button
            className="px-2 py-2 text-sm font-medium underline decoration-warm decoration-2 underline-offset-4"
            onClick={cancel}
            type="button"
          >
            Cancel
          </button>
        </div>
      ) : null}
      {message ? (
        <p
          className="mt-1 text-sm font-normal text-red-700 dark:text-red-400"
          role="alert"
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}
