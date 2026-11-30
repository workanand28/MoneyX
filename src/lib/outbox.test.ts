import "fake-indexeddb/auto";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  discardPendingChange,
  enqueueBill,
  enqueueBillEdit,
  enqueueContribution,
  flushCurrentUserOutbox,
  flushOutbox,
  getBillPhoto,
  getLastSyncedAt,
  listPendingChanges,
  registerBackgroundSync,
  retryPendingChange,
} from "./bill-photo-db";
import type { SyncOperation, SyncResult } from "./sync-schema";

const bill = (merchant = "Fresh Mart") => ({
  clientId: randomUUID() as string,
  merchant,
  billDate: "2026-11-29",
  source: "photo" as const,
  totalPaise: "10000",
  ocrConfidence: 85,
  items: [
    {
      name: "Apples",
      qty: 1,
      unitPricePaise: "10000",
      amountPaise: "10000",
      categoryId: null,
    },
  ],
  charges: [],
});

let ownerId = "";
let batches: SyncOperation[][] = [];

/** Answers every operation in a batch the same way. */
function answer(toResult: (operation: SyncOperation) => SyncResult) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      const operations = JSON.parse(String(init.body)) as SyncOperation[];
      batches.push(operations);
      return Response.json({
        data: { results: operations.map(toResult), syncedAt: 5 },
      });
    }),
  );
}

const saved = ({ clientId }: SyncOperation): SyncResult => ({
  clientId,
  status: "saved",
  id: `server-${clientId}`,
});

beforeEach(() => {
  ownerId = randomUUID();
  batches = [];
});

afterEach(() => vi.unstubAllGlobals());

describe("offline outbox", () => {
  it("sends bills, contributions and edits once, then empties", async () => {
    answer(saved);
    const payload = bill();
    await enqueueBillEdit({
      ownerId,
      clientId: randomUUID(),
      billId: "bill-1",
      updatedAt: "2026-11-29T10:00:00.000Z",
      payload: { merchant: "Renamed" },
    });
    await enqueueContribution(
      "goal-1",
      { clientId: randomUUID(), amountPaise: "300000" },
      ownerId,
    );
    await enqueueBill(payload, ownerId);
    expect(
      (await listPendingChanges(ownerId)).map(({ label }) => label),
    ).toEqual(["Fresh Mart", "Goal contribution", "Renamed"]);

    expect(await flushOutbox(ownerId)).toBe(3);
    expect(getLastSyncedAt()).toBe(5);
    expect(batches).toHaveLength(1);
    expect(batches[0]!.map(({ op }) => op)).toEqual([
      "bill.create",
      "contribution.create",
      "bill.update",
    ]);
    expect(batches[0]![0]).toMatchObject({ payload });
    expect(await listPendingChanges(ownerId)).toEqual([]);
    expect(await flushOutbox(ownerId)).toBe(0);
    expect(batches).toHaveLength(1);
  });

  it("keeps the photo of a bill that syncs later", async () => {
    answer(saved);
    const payload = bill();
    const photo = new Blob(["photo"], { type: "image/png" });
    await enqueueBill(payload, ownerId, photo);
    await flushOutbox(ownerId);
    const kept = await getBillPhoto(`server-${payload.clientId}`);
    expect(await kept?.text()).toBe("photo");
    expect(kept?.type).toBe("image/png");
    expect(await getBillPhoto("unknown")).toBeNull();
  });

  it("saves the bill even when its photo cannot be stored", async () => {
    const unreadable = new Blob(["photo"]);
    unreadable.arrayBuffer = () => Promise.reject(new Error("no space"));
    await enqueueBill(bill(), ownerId, unreadable);
    expect(await listPendingChanges(ownerId)).toHaveLength(1);
  });

  it("never sends another account's changes", async () => {
    answer(saved);
    await enqueueBill(bill(), "someone-else");
    expect(await flushOutbox(ownerId)).toBe(0);
    expect(batches).toEqual([]);
    expect(await listPendingChanges("someone-else")).toHaveLength(1);
  });

  it("keeps everything when the network or server fails", async () => {
    await enqueueBill(bill(), ownerId);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await expect(flushOutbox(ownerId)).rejects.toThrow("offline");
    for (const response of [
      new Response(null, { status: 503 }),
      new Response(null, { status: 401 }),
      Response.json({ data: {} }),
    ]) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
      await expect(flushOutbox(ownerId)).rejects.toThrow();
    }
    answer(({ clientId }) => ({ clientId, status: "retry" }));
    expect(await flushOutbox(ownerId)).toBe(0);
    expect(await listPendingChanges(ownerId)).toHaveLength(1);
  });

  it("holds a refused change for the user without blocking the others", async () => {
    const refused = bill("Refused");
    await enqueueBill(refused, ownerId);
    await enqueueBill(bill("Fine"), ownerId);
    answer((operation) =>
      operation.clientId === refused.clientId
        ? {
            clientId: operation.clientId,
            status: "rejected",
            message: "No such category.",
          }
        : saved(operation),
    );
    expect(await flushOutbox(ownerId)).toBe(1);
    expect(await listPendingChanges(ownerId)).toMatchObject([
      { label: "Refused", error: "No such category." },
    ]);
    // It is not sent again on its own…
    expect(await flushOutbox(ownerId)).toBe(0);
    expect(batches).toHaveLength(1);
    // …only when the user asks, or it is discarded.
    await retryPendingChange(refused.clientId);
    await flushOutbox(ownerId);
    expect(batches).toHaveLength(2);
    await discardPendingChange(refused.clientId);
    expect(await listPendingChanges(ownerId)).toEqual([]);
  });

  it("sends a large outbox in batches", async () => {
    answer(saved);
    for (let index = 0; index < 120; index += 1) {
      await enqueueBill(bill(), ownerId);
    }
    expect(await flushOutbox(ownerId)).toBe(120);
    expect(batches.map(({ length }) => length)).toEqual([100, 20]);
  });

  it("lets the service worker flush the signed-in user's outbox", async () => {
    await enqueueBill(bill(), ownerId);
    answer(saved);
    const post = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) =>
        init ? post(url, init) : Response.json({ data: { userId: ownerId } }),
      ),
    );
    expect(await flushCurrentUserOutbox()).toBe(1);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 401 })),
    );
    await expect(flushCurrentUserOutbox()).rejects.toThrow("401");
  });

  it("falls back quietly when background sync is unavailable or refused", async () => {
    vi.stubGlobal("navigator", {});
    expect(await registerBackgroundSync()).toBe(false);
    const register = vi.fn().mockRejectedValue(new Error("NotAllowedError"));
    vi.stubGlobal("navigator", {
      serviceWorker: { getRegistration: async () => ({ sync: { register } }) },
    });
    expect(await registerBackgroundSync()).toBe(false);
    register.mockResolvedValue(undefined);
    expect(await registerBackgroundSync()).toBe(true);
  });
});
