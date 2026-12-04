import Dexie, { liveQuery, type EntityTable, type Table } from "dexie";
import type { BillSaveInput, BillUpdateInput } from "@/lib/bills/schema";
import { refreshSessionToken } from "@/lib/session-token";
import {
  MAX_SYNC_OPERATIONS,
  syncResponseSchema,
  type SyncOperation,
  type SyncResult,
} from "@/lib/sync-schema";

export type ContributionOutboxPayload = {
  clientId: string;
  amountPaise: string;
};

/** Bytes, because WebKit refuses Blobs in IndexedDB in private windows. */
type StoredPhoto = { type: string; data: ArrayBuffer };

type BillPhotoRecord = {
  billId: string;
  /** A Blob in records saved before photos were stored as bytes. */
  photo: StoredPhoto | Blob;
  savedAt: string;
};

type OutboxRecord = {
  ownerId: string;
  clientId: string;
  /** Why the server refused it. Not sent again until the user retries. */
  error?: string;
};

export type BillOutboxRecord = OutboxRecord & {
  payload: BillSaveInput;
  createdAt: string;
  /** Moves to billPhotos once the server has given the bill its ID. */
  photo?: StoredPhoto | Blob | null;
};

export type ContributionOutboxRecord = OutboxRecord &
  ContributionOutboxPayload & {
    goalId: string;
    createdAt: string;
  };

export type BillEditOutboxRecord = OutboxRecord & {
  billId: string;
  updatedAt: string;
  payload: BillUpdateInput;
};

/** What the UI shows for one change that has not reached the server. */
export type PendingChange = {
  clientId: string;
  kind: "bill" | "contribution" | "edit";
  label: string;
  amountPaise: string | null;
  /** The goal savings are for; null for bills. */
  goalId: string | null;
  error: string | null;
};

class MoneyXLocalDatabase extends Dexie {
  billPhotos!: EntityTable<BillPhotoRecord, "billId">;
  billOutbox!: EntityTable<BillOutboxRecord, "clientId">;
  contributionOutbox!: EntityTable<ContributionOutboxRecord, "clientId">;
  billEditOutbox!: EntityTable<BillEditOutboxRecord, "clientId">;

  constructor() {
    super("moneyx-local");
    this.version(1).stores({ billPhotos: "billId" });
    this.version(2).stores({
      billPhotos: "billId",
      billOutbox: "clientId, createdAt",
      contributionOutbox: "clientId, goalId, createdAt",
      billEditOutbox: "clientId, billId, updatedAt",
    });
    this.version(3).stores({
      billPhotos: "billId",
      billOutbox: "clientId, ownerId, createdAt",
      contributionOutbox: "clientId, ownerId, goalId, createdAt",
      billEditOutbox: "clientId, ownerId, billId, updatedAt",
    });
    this.billPhotos = this.table("billPhotos");
    this.billOutbox = this.table("billOutbox");
    this.contributionOutbox = this.table("contributionOutbox");
    this.billEditOutbox = this.table("billEditOutbox");
  }
}

const localDatabase = new MoneyXLocalDatabase();

function outboxTables(): Table<OutboxRecord, string>[] {
  return [
    localDatabase.billOutbox,
    localDatabase.contributionOutbox,
    localDatabase.billEditOutbox,
  ] as unknown as Table<OutboxRecord, string>[];
}

export async function deleteBillPhoto(billId: string) {
  await localDatabase.billPhotos.delete(billId);
}

async function toStoredPhoto(photo: Blob): Promise<StoredPhoto> {
  return { type: photo.type, data: await photo.arrayBuffer() };
}

export async function saveBillPhoto(billId: string, photo: Blob) {
  await localDatabase.billPhotos.put({
    billId,
    photo: await toStoredPhoto(photo),
    savedAt: new Date().toISOString(),
  });
}

export async function getBillPhoto(billId: string) {
  const photo = (await localDatabase.billPhotos.get(billId))?.photo;
  if (!photo) return null;
  return photo instanceof Blob
    ? photo
    : new Blob([photo.data], { type: photo.type });
}

export async function enqueueBill(
  payload: BillSaveInput,
  ownerId: string,
  photo: Blob | null = null,
) {
  const record: BillOutboxRecord = {
    ownerId,
    clientId: payload.clientId,
    payload,
    createdAt: new Date().toISOString(),
  };
  try {
    await localDatabase.billOutbox.put({
      ...record,
      photo: photo ? await toStoredPhoto(photo) : null,
    });
  } catch (cause) {
    if (!photo) throw cause;
    // Full storage, for example. The bill matters more than its photo.
    await localDatabase.billOutbox.put({ ...record, photo: null });
  }
}

export async function enqueueContribution(
  goalId: string,
  payload: ContributionOutboxPayload,
  ownerId: string,
) {
  await localDatabase.contributionOutbox.put({
    ...payload,
    ownerId,
    goalId,
    createdAt: new Date().toISOString(),
  });
}

export async function enqueueBillEdit(record: BillEditOutboxRecord) {
  await localDatabase.billEditOutbox.put(record);
}

async function loadOutbox(ownerId: string) {
  const [bills, contributions, edits] = await Promise.all([
    localDatabase.billOutbox.where({ ownerId }).sortBy("createdAt"),
    localDatabase.contributionOutbox.where({ ownerId }).sortBy("createdAt"),
    localDatabase.billEditOutbox.where({ ownerId }).sortBy("updatedAt"),
  ]);
  return { bills, contributions, edits };
}

export async function listPendingChanges(
  ownerId: string,
): Promise<PendingChange[]> {
  const { bills, contributions, edits } = await loadOutbox(ownerId);
  return [
    ...bills.map((bill) => ({
      clientId: bill.clientId,
      kind: "bill" as const,
      label: bill.payload.merchant,
      amountPaise: bill.payload.totalPaise,
      goalId: null,
      error: bill.error ?? null,
    })),
    ...contributions.map((contribution) => ({
      clientId: contribution.clientId,
      kind: "contribution" as const,
      label: "Goal contribution",
      amountPaise: contribution.amountPaise,
      goalId: contribution.goalId,
      error: contribution.error ?? null,
    })),
    ...edits.map((edit) => ({
      clientId: edit.clientId,
      kind: "edit" as const,
      label: edit.payload.merchant ?? "Bill edit",
      amountPaise: edit.payload.totalPaise ?? null,
      goalId: null,
      error: edit.error ?? null,
    })),
  ];
}

/** Calls back with the pending changes now and whenever they change, including
 * from another tab or the service worker. Returns a function that stops it. */
export function watchPendingChanges(
  ownerId: string,
  onChange: (changes: PendingChange[]) => void,
) {
  const subscription = liveQuery(() => listPendingChanges(ownerId)).subscribe({
    next: onChange,
    error: () => undefined,
  });
  return () => subscription.unsubscribe();
}

export async function discardPendingChange(clientId: string) {
  await Promise.all(outboxTables().map((table) => table.delete(clientId)));
}

/** Lets a refused change be sent once more. */
export async function retryPendingChange(clientId: string) {
  await Promise.all(
    outboxTables().map((table) =>
      table
        .where("clientId")
        .equals(clientId)
        .modify((record) => {
          delete record.error;
        }),
    ),
  );
}

async function loadOperations(ownerId: string): Promise<SyncOperation[]> {
  const { bills, contributions, edits } = await loadOutbox(ownerId);
  const sendable = ({ error }: OutboxRecord) => !error;
  return [
    ...bills.filter(sendable).map(({ clientId, payload }) => ({
      clientId,
      op: "bill.create" as const,
      payload,
    })),
    ...contributions
      .filter(sendable)
      .map(({ clientId, goalId, amountPaise, createdAt }) => ({
        clientId,
        op: "contribution.create" as const,
        payload: { clientId, goalId, amountPaise, contributedAt: createdAt },
      })),
    ...edits
      .filter(sendable)
      .map(({ clientId, billId, updatedAt, payload }) => ({
        clientId,
        op: "bill.update" as const,
        payload: { billId, updatedAt, changes: payload },
      })),
  ];
}

let lastSyncedAt = 0;

/** The server time of the last sync this page or worker made. */
export function getLastSyncedAt() {
  return lastSyncedAt;
}

async function sendOperations(operations: SyncOperation[]) {
  await refreshSessionToken();
  const response = await fetch("/api/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(operations),
    // A request that never ends would hold the flush lock forever.
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 401) {
    throw new Error("Sign in again to sync your offline changes.");
  }
  if (!response.ok) {
    throw new Error(
      `Could not sync offline changes (HTTP ${response.status}).`,
    );
  }
  const parsed = syncResponseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new Error("The sync server returned an invalid response.");
  }
  lastSyncedAt = parsed.data.data.syncedAt;
  return parsed.data.data.results;
}

/** Records the server's answers; returns how many changes left the outbox. */
async function applyResults(results: SyncResult[]) {
  let synced = 0;
  for (const result of results) {
    if (result.status === "retry") continue;
    await localDatabase.transaction(
      "rw",
      [localDatabase.billPhotos, ...outboxTables()],
      async () => {
        const { clientId } = result;
        if (result.status === "rejected") {
          await Promise.all(
            outboxTables().map((table) =>
              table.update(clientId, { error: result.message }),
            ),
          );
          return;
        }
        const bill = await localDatabase.billOutbox.get(clientId);
        if (bill?.photo) {
          await localDatabase.billPhotos.put({
            billId: result.id,
            photo: bill.photo,
            savedAt: bill.createdAt,
          });
        }
        await Promise.all(
          outboxTables().map((table) => table.delete(clientId)),
        );
      },
    );
    if (result.status !== "rejected") synced += 1;
  }
  return synced;
}

async function flush(ownerId: string) {
  let synced = 0;
  for (;;) {
    const operations = (await loadOperations(ownerId)).slice(
      0,
      MAX_SYNC_OPERATIONS,
    );
    if (!operations.length) return synced;
    const results = await sendOperations(operations);
    synced += await applyResults(results);
    // Without progress, another round would only send the same operations.
    if (results.every(({ status }) => status === "retry")) return synced;
    if (operations.length < MAX_SYNC_OPERATIONS) return synced;
  }
}

/** Sends the owner's pending changes; returns how many are now on the server. */
export async function flushOutbox(ownerId: string): Promise<number> {
  // One flush at a time across tabs and the service worker. The server ignores
  // repeats anyway, so browsers without Web Locks are only less efficient.
  const locks = globalThis.navigator?.locks;
  return locks
    ? locks.request("moneyx-outbox", () => flush(ownerId))
    : flush(ownerId);
}

/** For the service worker, which does not know who is signed in. */
export async function flushCurrentUserOutbox() {
  const response = await fetch("/api/sync");
  if (!response.ok) {
    throw new Error(
      `Could not identify the sync account (HTTP ${response.status}).`,
    );
  }
  const body: unknown = await response.json();
  if (
    typeof body !== "object" ||
    body === null ||
    !("data" in body) ||
    typeof body.data !== "object" ||
    body.data === null ||
    !("userId" in body.data) ||
    typeof body.data.userId !== "string"
  ) {
    throw new Error("The sync server returned an invalid account.");
  }
  return flushOutbox(body.data.userId);
}

/** Asks the browser to sync later. Returns false where it cannot; the app then
 * syncs on its own when it is next open and online. */
export async function registerBackgroundSync() {
  try {
    if (!("serviceWorker" in navigator)) return false;
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration || !("sync" in registration)) return false;
    await registration.sync.register("moneyx-outbox");
    return true;
  } catch {
    // Browsers may refuse it, for example when background sync is blocked.
    return false;
  }
}
