import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextRefreshDelay, rememberSync } from "./stale-page";

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("stale pages", () => {
  it("leaves a page alone when nothing was synced", () => {
    expect(nextRefreshDelay(1_000)).toBeNull();
  });

  it("refreshes a page older than the sync, less often each time, then stops", () => {
    rememberSync(2_000);
    const delays = Array.from({ length: 6 }, () => nextRefreshDelay(1_000));
    expect(delays).toEqual([0, 1_000, 2_000, 4_000, 8_000, null]);
    expect(nextRefreshDelay(1_000)).toBeNull();
  });

  it("stops as soon as a page is as new as the sync", () => {
    rememberSync(2_000);
    expect(nextRefreshDelay(1_000)).toBe(0);
    expect(nextRefreshDelay(2_000)).toBeNull();
    expect(nextRefreshDelay(1_000)).toBeNull();
  });

  it("works without storage, and ignores unreadable records", () => {
    sessionStorage.setItem("moneyx-last-sync", "{");
    expect(nextRefreshDelay(0)).toBeNull();
    sessionStorage.setItem("moneyx-last-sync", '{"syncedAt":"x"}');
    expect(nextRefreshDelay(0)).toBeNull();
    vi.stubGlobal("sessionStorage", undefined);
    rememberSync(1);
    expect(nextRefreshDelay(0)).toBeNull();
  });
});
