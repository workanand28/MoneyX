"use client";

import { getSafeReturnPath } from "./auth-paths";

/** The same-origin `next` path from the current URL, or the fallback. */
export function getPostAuthPath(fallback: string): string {
  const { search, origin } = window.location;
  const next = new URLSearchParams(search).get("next");
  return getSafeReturnPath(next, origin) ?? fallback;
}
