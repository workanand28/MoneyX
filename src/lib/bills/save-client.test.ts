import "fake-indexeddb/auto";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listPendingChanges } from "../bill-photo-db";
import { saveNewBill } from "./save-client";
import { billSaveSchema } from "./schema";

function expense() {
  return billSaveSchema.parse({
    clientId: randomUUID(),
    merchant: "Cold drink",
    billDate: "2026-11-30",
    source: "manual",
    totalPaise: "4000",
    ocrConfidence: null,
    items: [
      {
        name: "Cold drink",
        qty: 1,
        unitPricePaise: "4000",
        amountPaise: "4000",
        categoryId: null,
      },
    ],
    charges: [],
  });
}

function respond(status: number, body: unknown, onLine = true) {
  const fetchMock = vi.fn(async () => Response.json(body, { status }));
  vi.stubGlobal("navigator", { onLine });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("saveNewBill", () => {
  it("saves online", async () => {
    respond(201, { data: { id: "bill-1" } });
    expect(await saveNewBill(expense(), "user-1")).toEqual({
      status: "saved",
      id: "bill-1",
    });
  });

  it("treats a retry of an already saved bill as saved", async () => {
    respond(409, {
      error: { code: "CLIENT_ID_CONFLICT", message: "Used." },
      data: { id: "bill-1" },
    });
    expect(await saveNewBill(expense(), "user-1")).toEqual({
      status: "saved",
      id: "bill-1",
    });
  });

  it("asks about a possible duplicate", async () => {
    const match = {
      id: "bill-1",
      merchant: "Cold drink",
      billDate: "2026-11-30",
      totalPaise: "4000",
    };
    respond(409, { error: { code: "DUPLICATE_BILL", message: "Same", match } });
    expect(await saveNewBill(expense(), "user-1")).toEqual({
      status: "duplicate",
      match,
    });
  });

  it.each([
    [422, { error: { code: "X", message: "Bad bill." } }, "Bad bill."],
    [500, {}, "HTTP 500"],
    [409, {}, "invalid conflict"],
    [201, {}, "invalid saved-bill"],
  ])("reports a %i response", async (status, body, message) => {
    respond(status, body);
    const result = await saveNewBill(expense(), "user-1");
    expect(result.status).toBe("error");
    expect(result).toMatchObject({ message: expect.stringContaining(message) });
  });

  it("reports an unreadable response", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>")));
    expect((await saveNewBill(expense(), "user-1")).status).toBe("error");
  });

  it("queues without a connection, and when the request fails", async () => {
    const owner = randomUUID();
    const unused = respond(201, {}, false);
    expect(await saveNewBill(expense(), owner)).toEqual({ status: "queued" });
    expect(unused).not.toHaveBeenCalled();
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("down")));
    expect(await saveNewBill(expense(), owner)).toEqual({ status: "queued" });
    expect(await listPendingChanges(owner)).toHaveLength(2);
  });
});
