"use client";

import dynamic from "next/dynamic";

/**
 * The bill review form, loaded only when a bill is scanned or edited: most
 * visits to Bills only list them, and this is the largest form in the app.
 */
export const BillReview = dynamic(
  () => import("./bill-review").then((mod) => mod.BillReview),
  { loading: () => <BillReviewLoading /> },
);

/** Starts the download early, for example while a scan is still being read. */
export function preloadBillReview() {
  void import("./bill-review");
}

function BillReviewLoading() {
  return (
    <div className="mt-4 space-y-3">
      <p className="sr-only" role="status">
        Loading the review form…
      </p>
      <div aria-hidden="true" className="animate-pulse space-y-3">
        <div className="h-4 w-32 rounded-full bg-muted" />
        {[0, 1, 2].map((row) => (
          <div className="h-10 rounded-2xl bg-muted" key={row} />
        ))}
      </div>
    </div>
  );
}
