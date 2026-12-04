/** Set in sessionStorage once the opening splash has played in this tab. */
export const SPLASH_SEEN_KEY = "moneyx-splash-seen";

/**
 * Set on <html> before first paint when the splash already played, so a
 * reload does not show it again. The root layout's inline script sets it.
 */
export const SPLASH_SEEN_ATTRIBUTE = "data-splash-seen";

/** Plays the splash again on the next sign-in in this tab. */
export function forgetSplash() {
  try {
    sessionStorage.removeItem(SPLASH_SEEN_KEY);
    document.documentElement.removeAttribute(SPLASH_SEEN_ATTRIBUTE);
  } catch {
    // Without storage the splash plays on every open, which is harmless.
  }
}
