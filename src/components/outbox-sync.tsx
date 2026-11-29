"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  discardPendingChange,
  flushOutbox,
  getLastSyncedAt,
  retryPendingChange,
  watchPendingChanges,
  type PendingChange,
} from "@/lib/bill-photo-db";
import { formatRupees } from "@/lib/money";
import { keepPagesAvailableOffline } from "@/lib/offline-pages";
import { nextRefreshDelay, rememberSync } from "@/lib/stale-page";

export function OutboxSync({
  ownerId,
  renderedAt,
}: {
  ownerId: string;
  /** When the server rendered this page. */
  renderedAt: number;
}) {
  const router = useRouter();
  const [changes, setChanges] = useState<PendingChange[]>([]);
  const [message, setMessage] = useState("");
  const sendableCount = useRef(0);

  const refreshIfStale = useCallback(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      const delay = nextRefreshDelay(renderedAt);
      if (delay === null) return;
      timer = setTimeout(() => {
        if (navigator.onLine) router.refresh();
        check();
      }, delay);
    };
    check();
    return () => clearTimeout(timer);
  }, [renderedAt, router]);

  const flush = useCallback(async () => {
    if (!navigator.onLine) return;
    try {
      const synced = await flushOutbox(ownerId);
      if (synced > 0) {
        setMessage(
          `${synced} offline ${synced === 1 ? "change" : "changes"} synced.`,
        );
        // This page may have been rendered before they were saved, and the
        // watcher below may start only after they have left the outbox.
        rememberSync(getLastSyncedAt());
        refreshIfStale();
      }
    } catch (cause) {
      // A dropped connection is not news; the changes stay listed as waiting.
      if (navigator.onLine && !(cause instanceof TypeError)) {
        setMessage(
          cause instanceof Error
            ? cause.message
            : "Could not sync offline changes.",
        );
      }
    }
  }, [ownerId, refreshIfStale]);

  useEffect(() => {
    // Installed apps are resumed rather than reloaded, so becoming visible is
    // "app open" too.
    const onVisible = () => {
      if (document.visibilityState === "visible") void flush();
    };
    const onOnline = () => void flush();
    void Promise.resolve().then(flush);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [flush]);

  // A reload while reconnecting can be answered with the offline copy, which
  // predates what was just synced. Runs again when a refresh brings a new page.
  useEffect(() => refreshIfStale(), [refreshIfStale]);

  useEffect(
    () =>
      watchPendingChanges(ownerId, (next) => {
        setChanges(next);
        // Fewer than before means some were saved, here or in the background.
        const count = next.filter(({ error }) => !error).length;
        if (count < sendableCount.current && navigator.onLine) {
          // Recorded first, since a refresh may turn into a reload.
          if (getLastSyncedAt() > 0) {
            rememberSync(getLastSyncedAt());
            refreshIfStale();
          } else {
            // The service worker synced, so its time is not known here.
            router.refresh();
          }
        }
        sendableCount.current = count;
      }),
    [ownerId, refreshIfStale, router],
  );

  useEffect(() => keepPagesAvailableOffline(), []);

  const waiting = changes.filter(({ error }) => !error);
  const refused = changes.filter(({ error }) => error);
  if (!message && !changes.length) return null;

  return (
    <section
      aria-label="Offline changes"
      className="mx-auto max-w-3xl space-y-2 px-6 pt-4 text-sm"
    >
      {message ? (
        <p className="text-muted-foreground" role="status">
          {message}
        </p>
      ) : null}
      {waiting.length ? (
        <div className="border-l-2 border-ink py-1 pl-3">
          <p className="font-medium">Waiting to sync</p>
          <ul className="mt-1 text-muted-foreground">
            {waiting.map((change) => (
              <li className="flex justify-between gap-3" key={change.clientId}>
                <span>{change.label}</span>
                {change.amountPaise ? (
                  <span className="tabular-nums">
                    {formatRupees(BigInt(change.amountPaise))}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {refused.map((change) => (
        <div
          className="border-l-2 border-amber-500 py-1 pl-3 text-amber-900 dark:text-amber-200"
          key={change.clientId}
          role="alert"
        >
          <p>
            {change.label} could not be synced: {change.error}
          </p>
          <div className="mt-2 flex gap-2">
            <button
              className="py-1.5 font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground"
              onClick={() =>
                void retryPendingChange(change.clientId).then(flush)
              }
              type="button"
            >
              Try again
            </button>
            <button
              className="py-1.5 font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground"
              onClick={() => {
                if (
                  window.confirm("Discard this change? This can't be undone.")
                ) {
                  void discardPendingChange(change.clientId);
                }
              }}
              type="button"
            >
              Discard
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
