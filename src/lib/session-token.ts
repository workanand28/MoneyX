type ClerkGlobal = {
  session?: { getToken(): Promise<string | null> } | null;
};

const REFRESH_TIMEOUT_MS = 5_000;

/**
 * Renews the session cookie if it has expired. Clerk's tokens last about a
 * minute and are not renewed offline, so a device that has just reconnected
 * would otherwise be refused. Never throws: without Clerk (in the service
 * worker, or not loaded yet) the request goes out with the cookie there is.
 */
export async function refreshSessionToken(): Promise<void> {
  if (typeof window === "undefined") return;
  const { session } = (window as { Clerk?: ClerkGlobal }).Clerk ?? {};
  if (!session) return;
  await Promise.race([
    session.getToken().catch(() => null),
    new Promise((resolve) => setTimeout(resolve, REFRESH_TIMEOUT_MS)),
  ]);
}
