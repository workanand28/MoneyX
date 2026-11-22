import { afterEach, describe, expect, it, vi } from "vitest";
import { refreshSessionToken } from "./session-token";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("refreshSessionToken", () => {
  it("asks Clerk for a current token", async () => {
    const getToken = vi.fn().mockResolvedValue("token");
    vi.stubGlobal("window", { Clerk: { session: { getToken } } });
    await refreshSessionToken();
    expect(getToken).toHaveBeenCalledOnce();
  });

  it("does nothing in a worker, before Clerk loads, or when signed out", async () => {
    await refreshSessionToken();
    vi.stubGlobal("window", {});
    await refreshSessionToken();
    vi.stubGlobal("window", { Clerk: { session: null } });
    await refreshSessionToken();
  });

  it("gives up on a failing or stuck refresh", async () => {
    const getToken = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("window", { Clerk: { session: { getToken } } });
    await refreshSessionToken();

    vi.useFakeTimers();
    getToken.mockReturnValue(new Promise(() => undefined));
    const stuck = refreshSessionToken();
    await vi.advanceTimersByTimeAsync(5_000);
    await stuck;
  });
});
