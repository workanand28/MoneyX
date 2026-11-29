import { headers } from "next/headers";
import { NextResponse } from "next/server";
import {
  errorResponse,
  invalidJsonError,
  readJsonBody,
  validationError,
} from "@/lib/api-response";
import { auth } from "@/lib/auth";
import { limitBillCreation } from "@/lib/rate-limit";
import { applySyncOperation } from "@/lib/sync";
import { syncRequestSchema, type SyncResult } from "@/lib/sync-schema";

async function getUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user.id ?? null;
}

function unauthorized() {
  return errorResponse(401, "UNAUTHORIZED", "Sign in to sync offline changes.");
}

/** Tells the service worker whose outbox it may send. */
export async function GET() {
  const userId = await getUserId();
  if (!userId) return unauthorized();
  return NextResponse.json({ data: { userId } });
}

export async function POST(request: Request) {
  const userId = await getUserId();
  if (!userId) return unauthorized();

  const body = await readJsonBody(request);
  if (body === undefined) return invalidJsonError();
  const parsed = syncRequestSchema.safeParse(body);
  if (!parsed.success) {
    return validationError(parsed.error, "Invalid sync request.");
  }

  // Refused as a whole, so the device keeps every change and tries again later.
  const newBills = parsed.data.filter(({ op }) => op === "bill.create").length;
  if (newBills > 0) {
    const limited = await limitBillCreation(userId, newBills);
    if (limited) return limited;
  }

  // In order, so a bill exists before anything that refers to it.
  const results: SyncResult[] = [];
  for (const operation of parsed.data) {
    results.push(await applySyncOperation(userId, operation));
  }
  return NextResponse.json({ data: { results, syncedAt: Date.now() } });
}
