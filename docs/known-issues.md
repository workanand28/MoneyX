# Known issues and limits

No open P0 or P1 issues. These are P2s and limits, each with how to see it.

| # | Issue | How to see it |
|---|---|---|
| 1 | A split bill's share is divided between categories by the whole bill's items, because shares are stored per bill. Someone who skipped the alcohol still sees part of their share under Alcohol. Totals are exact. | Split a bill by item so one member has no Alcohol, then open their Summary. |
| 2 | The bill parser cannot pair a column of names with a separate column of amounts, and skips amounts marked `Cr` or ending in `-`. The review screen shows the gap and offers to add it. | Capture a bill photo with two separate columns. |
| 3 | The sign-in page's Lighthouse performance is about 70 with Clerk's development keys. It loads Clerk's code and, in development only, redirects through Clerk first. Measure it again with production keys. | `pnpm dlx lighthouse http://localhost:3100/sign-in` |
| 4 | Screens opened offline show data from when the app was last put away online, at most a minute old by then. | Add a bill, then reopen the app in airplane mode within a minute. |
| 5 | An email changed and verified in Clerk reaches MoneyX within a day, not at once. | Change the primary email in the profile menu, then read `GET /api/me`. |
| 6 | Content Security Policy allows inline scripts. Pages are prerendered and kept for offline use, so they cannot carry a per-request nonce. | Response headers of any page. |
| 7 | Debt reminders repeat every day until the debt is settled. Each replaces the previous one on the phone. | Leave a debt open for two days with reminders on. |

## Not covered by automated tests

- Push notifications in Safari: Playwright's WebKit has no push service.
- The service worker in Safari and Firefox, including a cold start in airplane mode:
  Playwright can only take a service worker offline in Chromium, so those browsers run
  without it. Saving offline and syncing on reconnect are tested in all of them.
- Real Clerk sign-up, Google sign-in and sign-out. The smoke test covers signing in once
  it has a demo user.
