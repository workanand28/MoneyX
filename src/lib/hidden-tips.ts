import { normalizeExpenseName } from "./expense-suggestions";

/**
 * Savings tips the user has hidden, such as something they cannot cut that
 * the tips took for a habit. Kept on this device, per user.
 */
const listeners = new Set<() => void>();

function storageKey(userId: string) {
  return `moneyx:hidden-tips:${userId}`;
}

export function hiddenTipKey(name: string) {
  return normalizeExpenseName(name);
}

export function subscribeHiddenTips(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** The raw stored list, a string so React can compare snapshots. */
export function readHiddenTips(userId: string): string {
  try {
    return localStorage.getItem(storageKey(userId)) ?? "[]";
  } catch {
    return "[]";
  }
}

export function parseHiddenTips(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((key): key is string => typeof key === "string")
      : [];
  } catch {
    return [];
  }
}

export function writeHiddenTips(userId: string, keys: readonly string[]) {
  try {
    if (keys.length) {
      localStorage.setItem(storageKey(userId), JSON.stringify([...keys]));
    } else {
      localStorage.removeItem(storageKey(userId));
    }
  } catch {
    // Private windows may refuse storage; the tip then stays shown.
  }
  for (const listener of listeners) listener();
}
