export const SIGN_IN_PATH = "/sign-in";
export const SIGN_UP_PATH = "/sign-up";

/** A same-origin path to return to, or null. Accepts Clerk's absolute URLs. */
export function getSafeReturnPath(
  value: string | string[] | null | undefined,
  origin: string,
): string | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const base = new URL(origin);
    const destination = new URL(value, base);
    return destination.origin === base.origin
      ? `${destination.pathname}${destination.search}${destination.hash}`
      : null;
  } catch {
    return null;
  }
}

/** Onboarding, then on to the page first asked for (such as an invite). */
export function getOnboardingPath(returnPath: string | null): string {
  return returnPath
    ? `/onboarding?next=${encodeURIComponent(returnPath)}`
    : "/onboarding";
}
