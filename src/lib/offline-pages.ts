/** Screens the service worker keeps a copy of for opening without a network. */
export const OFFLINE_PAGES = ["/home", "/bills", "/goals", "/summary"];

const MIN_STORE_INTERVAL_MS = 60_000;

/** Cleared on sign-out with every other private cache. */
export const OFFLINE_PAGES_CACHE = "moneyx-pages";

/**
 * Stores a copy of each screen. In-app navigation never loads them as documents,
 * so without this a cold start in airplane mode would only find screens that
 * happened to be reloaded. Returns a function that stops listening.
 */
export function keepPagesAvailableOffline() {
  if (!("serviceWorker" in navigator)) return () => undefined;
  const { serviceWorker } = navigator;
  let storedAt = 0;
  const store = () => {
    if (!serviceWorker.controller || !navigator.onLine) return;
    storedAt = Date.now();
    for (const path of OFFLINE_PAGES) {
      // The worker caches the response on its way through.
      void fetch(path).catch(() => undefined);
    }
  };
  // Leaving the app is the last chance to keep what was just added.
  const storeWhenLeaving = () => {
    if (
      document.visibilityState === "hidden" &&
      Date.now() - storedAt > MIN_STORE_INTERVAL_MS
    ) {
      store();
    }
  };
  store();
  // A new worker drops copies that point at the previous build's files.
  serviceWorker.addEventListener("controllerchange", store);
  document.addEventListener("visibilitychange", storeWhenLeaving);
  return () => {
    serviceWorker.removeEventListener("controllerchange", store);
    document.removeEventListener("visibilitychange", storeWhenLeaving);
  };
}
