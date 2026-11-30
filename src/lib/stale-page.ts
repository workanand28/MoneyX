const KEY = "moneyx-last-sync";
const MAX_TRIES = 5;

type SyncRecord = { syncedAt: number; tries: number };

function read(): SyncRecord | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    return typeof value === "object" &&
      value !== null &&
      "syncedAt" in value &&
      "tries" in value &&
      typeof value.syncedAt === "number" &&
      typeof value.tries === "number"
      ? { syncedAt: value.syncedAt, tries: value.tries }
      : null;
  } catch {
    return null;
  }
}

function write(record: SyncRecord | null) {
  try {
    if (record) sessionStorage.setItem(KEY, JSON.stringify(record));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Without storage the page is only as fresh as its last refresh.
  }
}

/** Remembers, across a reload, when the server last saved offline changes. */
export function rememberSync(syncedAt: number) {
  write({ syncedAt, tries: 0 });
}

/**
 * How long to wait before refreshing a page the server rendered at `renderedAt`,
 * or null when it already shows the last sync. Both are server times. Waits
 * longer each time and then gives up, since a refresh that fails may reload.
 */
export function nextRefreshDelay(renderedAt: number): number | null {
  const record = read();
  if (!record) return null;
  if (renderedAt >= record.syncedAt || record.tries >= MAX_TRIES) {
    write(null);
    return null;
  }
  write({ ...record, tries: record.tries + 1 });
  return record.tries === 0 ? 0 : 500 * 2 ** record.tries;
}
