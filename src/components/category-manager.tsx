"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import type { BillReviewCategory } from "@/components/bill-review";
import { createCategory, deleteCategory } from "@/lib/categories-client";

/** Lists the user's own categories, to add more or delete one. */
export function CategoryManager({
  categories,
}: {
  categories: BillReviewCategory[];
}) {
  const router = useRouter();
  const inputId = useId();
  const own = categories.filter(({ custom }) => custom);
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function add(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError("Enter a name for the category.");
    setPending(true);
    setError("");
    setNotice("");
    const result = await createCategory(name);
    setPending(false);
    if (!result.ok) return setError(result.message);
    setName("");
    if (result.existed) {
      setNotice(`${result.category.name} is already a category.`);
      return;
    }
    setNotice(`${result.category.name} added.`);
    router.refresh();
  }

  async function remove(category: BillReviewCategory) {
    if (
      !window.confirm(
        `Delete the ${category.name} category? Items in it become uncategorized, and group rules for it are removed.`,
      )
    ) {
      return;
    }
    setDeletingId(category.id);
    setError("");
    setNotice("");
    const result = await deleteCategory(category.id);
    setDeletingId(null);
    if (!result.ok) return setError(result.message);
    setNotice(`${category.name} deleted.`);
    router.refresh();
  }

  return (
    <details className="mt-6 border-t pt-4">
      <summary className="cursor-pointer text-sm font-semibold">
        Your categories{own.length ? ` (${own.length})` : ""}
      </summary>
      <div className="mt-3 space-y-4">
        <p className="text-sm text-muted-foreground">
          Add categories for what you spend on, like Pet care or Gym. They
          appear in every category list, and items named like one are filed
          under it.
        </p>
        {own.length ? (
          <ul aria-label="Your categories" className="flex flex-wrap gap-2">
            {own.map((category) => (
              <li
                className="flex items-center gap-1 rounded-full bg-secondary py-1 pr-1 pl-3 text-sm font-medium"
                key={category.id}
              >
                {category.name}
                <button
                  aria-label={`Delete ${category.name} category`}
                  className="pressable rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                  disabled={deletingId === category.id}
                  onClick={() => void remove(category)}
                  type="button"
                >
                  <X aria-hidden="true" size={14} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">None yet.</p>
        )}
        <form className="flex gap-2" onSubmit={(event) => void add(event)}>
          <label className="sr-only" htmlFor={inputId}>
            New category name
          </label>
          <input
            className="block min-w-0 flex-1 rounded-lg border bg-card px-3 py-2 text-sm"
            id={inputId}
            maxLength={40}
            onChange={(event) => setName(event.currentTarget.value)}
            placeholder="New category, e.g. Pet care"
            value={name}
          />
          <button
            className="rounded-xl bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
            disabled={pending}
            type="submit"
          >
            {pending ? "Adding…" : "Add category"}
          </button>
        </form>
        {error ? (
          <p className="text-sm text-red-700 dark:text-red-400" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="text-sm text-muted-foreground" role="status">
            {notice}
          </p>
        ) : null}
      </div>
    </details>
  );
}
