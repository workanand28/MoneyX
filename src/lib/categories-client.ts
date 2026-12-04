import type { BillReviewCategory } from "@/components/bill-review";
import { categoryResponseSchema } from "./category-schema";

type Result =
  | { ok: true; category: BillReviewCategory; existed: boolean }
  | { ok: false; message: string };

const offline = "Connect to the internet to change your categories.";

/**
 * Makes a category of the user's own. A name that is already a category
 * gives that one back instead of an error, so the form can just pick it.
 */
export async function createCategory(name: string): Promise<Result> {
  if (!navigator.onLine) return { ok: false, message: offline };
  try {
    const response = await fetch("/api/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const body = categoryResponseSchema.safeParse(await response.json());
    if (!body.success) throw new Error();
    const { data, error } = body.data;
    if (response.ok && data)
      return { ok: true, category: data, existed: false };
    if (error?.existing) {
      return { ok: true, category: error.existing, existed: true };
    }
    return { ok: false, message: error?.message ?? "Could not add it." };
  } catch {
    return { ok: false, message: "Could not add the category. Try again." };
  }
}

export async function deleteCategory(
  id: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!navigator.onLine) return { ok: false, message: offline };
  try {
    const response = await fetch(`/api/categories/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (response.ok) return { ok: true };
    const body = categoryResponseSchema.safeParse(await response.json());
    return {
      ok: false,
      message:
        (body.success && body.data.error?.message) ||
        "Could not delete the category.",
    };
  } catch {
    return { ok: false, message: "Could not delete the category. Try again." };
  }
}
