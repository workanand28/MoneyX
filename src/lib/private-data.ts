import { unsubscribeFromPush } from "./push-client";
import { forgetSplash } from "./splash";

/** Drops cached private pages and API responses, keeping the app shell. */
async function clearPrivateCaches() {
  if (!("caches" in globalThis)) return;
  const names = await caches.keys();
  await Promise.all(
    names
      .filter((name) => !name.includes("precache"))
      .map((name) => caches.delete(name)),
  );
}

/**
 * Removes what the signed-in account left on this device. Offline changes that
 * have not synced stay: they are kept per account until it signs in again.
 */
export async function clearPrivateData() {
  // The next account to sign in here sees the opening splash.
  forgetSplash();
  // Otherwise this device keeps showing the account's reminders.
  await unsubscribeFromPush().catch(() => undefined);
  await clearPrivateCaches().catch(() => undefined);
}
