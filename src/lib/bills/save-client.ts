import type { z } from "zod";
import { enqueueBill, registerBackgroundSync } from "@/lib/bill-photo-db";
import { refreshSessionToken } from "@/lib/session-token";
import {
  billApiErrorSchema,
  clientIdConflictResponseSchema,
  duplicateBillResponseSchema,
  savedBillResponseSchema,
  type BillSaveInput,
} from "./schema";

export type DuplicateBillMatch = z.infer<
  typeof duplicateBillResponseSchema
>["error"]["match"];

export type SaveBillResult =
  | { status: "saved"; id: string }
  | { status: "queued" }
  | { status: "duplicate"; match: DuplicateBillMatch }
  | { status: "error"; message: string };

// On a connection this slow the bill is queued instead; a retry is harmless.
export const SAVE_TIMEOUT_MS = 20_000;

/** Saves a new bill, or queues it on this device when there is no connection. */
export async function saveNewBill(
  payload: BillSaveInput,
  userId: string,
  photo: Blob | null = null,
): Promise<SaveBillResult> {
  let response: Response | null = null;
  if (navigator.onLine) {
    try {
      await refreshSessionToken();
      response = await fetch("/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(SAVE_TIMEOUT_MS),
      });
    } catch {
      response = null;
    }
  }
  if (!response) {
    await enqueueBill(payload, userId, photo);
    await registerBackgroundSync();
    return { status: "queued" };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return {
      status: "error",
      message: "The server returned an unreadable response.",
    };
  }
  if (response.status === 409) {
    const duplicate = duplicateBillResponseSchema.safeParse(body);
    if (duplicate.success) {
      return { status: "duplicate", match: duplicate.data.error.match };
    }
    // An earlier attempt saved this bill, but its response was lost.
    const conflict = clientIdConflictResponseSchema.safeParse(body);
    return conflict.success
      ? { status: "saved", id: conflict.data.data.id }
      : {
          status: "error",
          message: "The server returned an invalid conflict response.",
        };
  }
  if (!response.ok) {
    const apiError = billApiErrorSchema.safeParse(body);
    return {
      status: "error",
      message: apiError.success
        ? apiError.data.error.message
        : `Could not save this bill (HTTP ${response.status}).`,
    };
  }
  const saved = savedBillResponseSchema.safeParse(body);
  return saved.success
    ? { status: "saved", id: saved.data.data.id }
    : {
        status: "error",
        message: "The server returned an invalid saved-bill response.",
      };
}
