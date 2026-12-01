# MoneyX

MoneyX is a Next.js PWA for personal and shared expense tracking, bill splitting, savings planning, and month-end summaries.

## Local setup with Clerk and Supabase

1. Install Node.js 22 and pnpm, then create a Supabase development project.
2. Copy `.env.example` to `.env`. In the Supabase dashboard, copy the Transaction
   Pooler URI to `DATABASE_URL` (port `6543`, with `pgbouncer=true`) and the Session
   Pooler URI to `DIRECT_URL` (port `5432`). These URLs contain your database
   password; keep `.env` private.
3. Sign in to the Clerk CLI, link this project to its Clerk application, and write the
   development keys to `.env.local`:

   ```bash
   pnpm dlx clerk@latest auth login
   pnpm dlx clerk@latest link
   pnpm dlx clerk@latest env pull
   ```

   `CLERK_SECRET_KEY` must stay on the server.
4. Set `INVITE_TOKEN_SECRET` in `.env` to a random string of at least 32 characters;
   it signs group invite links.
5. Install dependencies:

   ```bash
   pnpm install
   ```

6. Generate Prisma and apply migrations to the Supabase project:

   ```bash
   pnpm db:generate
   pnpm exec prisma migrate deploy
   pnpm db:seed
   ```

The seed is repeatable and creates the English/Hinglish categories, a demo user
(`demo@moneyx.app`), their profile, and a PS5 goal. The demo user is seed data, not a
Clerk login.

Clerk handles sign-up, sign-in and sign-out (`/sign-in`, `/sign-up`); Supabase is only the
Postgres database, reached through Prisma. The first signed-in request creates the
MoneyX `User` row, or links an existing one when Clerk has verified the same email, so
app data always belongs to MoneyX's own user ID. Which sign-in methods are offered is
set in the Clerk dashboard. `src/proxy.ts` sends signed-out visitors to sign in and back;
every page and API route also checks the session itself through `src/lib/auth.ts`.

Clerk session tokens last about a minute and cannot be renewed offline, so requests that
follow a reconnect, such as the outbox sync, renew the token first. The service worker
keeps a copy of Clerk's code for cold starts in airplane mode and never stores its API
responses.

Supabase exposes the `public` schema over its REST API, so every table must have row
level security. The migrations enable it on all current tables; a migration that adds a
table must also run `ALTER TABLE "NewTable" ENABLE ROW LEVEL SECURITY;`.

For a local PostgreSQL alternative, run `docker compose up -d postgres` and set both
database URLs to `postgresql://moneyx:moneyx-local@localhost:5432/moneyx`.

## Deploy previews with Vercel and Supabase

`vercel.json` runs the PWA build with Webpack, which is required for the Serwist worker.
Import the Git repository into Vercel and connect the repository so pushes and pull
requests on non-production branches receive [Preview deployments](https://vercel.com/docs/deployments/environments)
automatically.
Enable Vercel's system environment variables so Preview deployments can use
`VERCEL_URL`.

Create a Supabase Postgres project for Production and a separate project for Preview
deployments. Follow the [Supabase Prisma connection guide](https://supabase.com/docs/guides/database/prisma)
for the current connection-string format. In Vercel, configure these environment
variables separately for each environment:

- `DATABASE_URL`: Supabase Transaction pooler URL (port `6543`) for app traffic; include
  `pgbouncer=true`.
- `DIRECT_URL`: Supabase Session pooler URL (port `5432`) for Prisma migrations. Use
  Supabase's direct connection URL instead if the deployment environment supports it.
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`: the keys of a Clerk
  production instance for Production, and of its development instance for Preview.
- `CLERK_JWT_KEY` (optional): the instance's JWT public key, to verify sessions without
  a network call.
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT`: configure Web Push
  reminders. Keep the private key server-side.
- `CRON_SECRET`: protect the scheduled reminder endpoint. Add `APP_URL` and
  `CRON_SECRET` as GitHub Actions secrets for the daily workflow.

Google sign-in in a Clerk production instance needs your own Google OAuth credentials.
Apply schema migrations to each Supabase project using
`pnpm exec prisma migrate deploy` with that project's `DIRECT_URL` available. Never use
the Production database for Preview deployments or commit database URLs and secrets.

## PWA install and offline shell

The production build registers the Serwist worker, precaches the app assets, icons, and
`/offline` fallback. Install MoneyX from the landing page or Home screen where the
browser supports the install prompt. On iPhone and iPad Safari, use Share → Add to Home
Screen. The service worker is intentionally disabled during development.

Bills and goal contributions created without a connection are saved in a Dexie
outbox with stable client IDs, and a bill's photo moves to its server ID once it has
synced. The app flushes the outbox when it opens, returns to the foreground or comes
back online; browsers with Background Sync also retry while it is closed. Changes that
are still waiting are listed at the top of every screen, and one the server refuses can
be retried or discarded there.

`POST /api/sync` takes up to 100 `{ clientId, op, payload }` operations (`bill.create`,
`bill.update`, `contribution.create`) and answers each one separately as `saved`,
`duplicate`, `stale`, `rejected` or `retry`. Sending a batch again never applies it
twice, derived values such as shares and saved totals are always recomputed on the
server, and an offline edit applies only when its `updatedAt` is newer than the server
copy.

The service worker keeps a copy of Home, Bills, Goals and Summary so the installed app
opens in airplane mode. Those copies are private to the device and are removed on
sign-out. They show the data as of the last time the app was opened online.

## Bill photo capture

The Bills screen accepts a photo from the camera or gallery. Large images are resized
to a maximum 1600 px long edge in the browser; the resized preview stays in page memory
and is not uploaded or persisted. A separate grayscale, contrast-stretched, Otsu-
thresholded PNG is prepared locally for OCR; the original color preview is retained.
Tesseract.js loads only when OCR is first requested and reuses one English worker.
The worker, WASM core variants, and English model are served from `public/tesseract`
and precached by the production service worker, so bill text recognition also works
offline. The photo and recognized text remain in page memory.
A pure parser in `src/lib/ocr/parse.ts` converts recognized lines into a bill draft
with merchant, date, items, charges, total, and GSTIN validation; monetary values
remain integer paise. The review screen lets you edit, add, or remove items, assign
categories, and adjust the bill total. It shows Tesseract's confidence score and warns
until items and charges are within ₹1 of that total. The review draft stays in page
memory until saved. Saving posts the validated bill data to `/api/bills`; the photo
is stored locally in IndexedDB (Dexie) keyed by the saved bill ID and is never sent
to the server. Categories are suggested from English and Hinglish keywords. A
user-specific item rule takes precedence over that merchant's last manually chosen
category, which takes precedence over keyword matching. Manual category changes
save both the item rule and merchant memory through the authenticated
`/api/categorization` endpoint. A possible duplicate with the same merchant, total,
and date prompts for confirmation (`409 DUPLICATE_BILL`). Reusing a `clientId` returns
`409 CLIENT_ID_CONFLICT` with the existing bill ID so the client can recover safely
from a retry. The bill detail API checks ownership and denies access to another user's bill.
Saved bills are grouped using Asia/Kolkata cycle dates (cycle day 31 clamps to the
month's final day) and can be searched by merchant or filtered by item category.

## Groups and bill splitting

The Groups screen supports flat, trip, and friends groups, reusable seven-day
signed invite links, joining, and leaving. Group members can add category rules
to exclude someone (for example, Rohan from Alcohol) or assign fixed ratio
weights (for example, Housing at 40/30/30). The seeded categories include
Housing and Alcohol.

The bill owner can split a saved bill with group members equally, by item, by
shares, or by percentage. Tax, service charges, and discounts are allocated by
each member's item subtotal. The authenticated split API recalculates shares
from the stored bill and group rules, stores paise-accurate shares, and rejects
invalid allocations or a bill whose stored items and charges do not match its
total. When the payer is eligible for an allocation, they receive all rounding
remainder; if category rules exclude the payer, the remainder is distributed
among eligible members using largest remainder. Group membership and category rules are
available at `/api/groups`, `/api/groups/[groupId]/members/me`, and
`/api/groups/[groupId]/rules`; invites use
`/api/groups/[groupId]/invite` and `/api/groups/join`, and bill splits use
`/api/groups/[groupId]/split`. Group balances are available at
`/api/groups/[groupId]/balances`; settlement requests and confirmations use
`/api/groups/[groupId]/settlements` and
`/api/groups/[groupId]/settlements/[settlementId]/confirm`. Save the current
user's receiving UPI ID at `/api/me/upi-vpa`.

Group balances net what each member paid against their `Share` rows and produce
suggested transfers by matching the largest debtor with the largest creditor.
Members can save a UPI ID on the Groups screen; payment links encode the exact
amount in rupees and paise. A payment remains pending until both the sender and
recipient confirm it. Pending payments do not change balances, and members
cannot leave a group with an outstanding balance or an unconfirmed payment.
The Summary screen's True Spend totals are calculated from each member's
`Share` rows rather than the full bills they happened to pay. The summary and
dashboard use the same Asia/Kolkata cycle boundaries (`src/lib/cycle.ts`) as the Bills
screen, whose per-cycle True Spend includes your share of bills others paid, so the
two always agree. They show spend by category, top five bills, change against the
previous cycle, what you owe and are owed, goal progress, days remaining, and a
suggested split of the surplus by goal priority and deadline, less what was already
saved to goals this cycle. "Safe to spend per day" sets aside what the chosen goal
plans take from income. Because shares are stored per bill, a split bill's share is
divided between categories in proportion to the whole bill's items.

`GET /api/summary?cycle=2026-11` returns a cycle's summary as JSON and
`GET /api/summary/pdf?cycle=2026-11` as a PDF; the Summary screen can step through past
cycles and download or share the PDF. The PDF embeds Noto Sans (`assets/fonts`, OFL)
because the standard PDF fonts have no ₹ sign.

Turn on phone reminders from Home to receive cycle-end, planned goal contribution,
and group debt notifications. The daily GitHub Actions workflow calls the
protected `/api/cron/reminders` endpoint at 09:00 IST. Run `pnpm vapid:generate`, set
the VAPID variables and `CRON_SECRET` on the server, and add `APP_URL` and
`CRON_SECRET` as GitHub Actions secrets before enabling it. Expired subscriptions are
removed, and signing out unsubscribes the device.

## Goals and savings planner

The Goals screen uses the monthly income and cycle day saved during onboarding.
It supports one-off income entries, goal creation and editing by target date or
duration, priority, initial savings, and logged contributions. Contributions
update the goal's saved amount transactionally and are idempotent by client ID.
The planner uses integer paise and returns the documented PS5 example: for a
₹69,990 target, ₹5,000 monthly income, and six months, it calculates ₹11,665
required per month and shows the hit-date, hybrid, save-80%, and save-60% options.
The selected option is stored with the goal, and its progress is shown in a
progress ring. The planner also estimates how a purchase delays each goal and
suggests category trims from the user's bill shares to help close a savings
tracking gap. Extra income is recorded separately and is not automatically
allocated across goals.

Each goal also shows date- and minimum-amount-matched FD, RD, Treasury bill,
bond, and savings-account examples from `data/rates.json`. Interest is estimated
with integer paise arithmetic; recommendations link to their sources and show
their as-of date, risk, liquidity, and stale-rate warning. These are educational
estimates only; MoneyX does not offer or execute investments. Run
Month-only source dates display as month and year, with freshness measured from the
recorded month-end. Run `pnpm rates:check` to fail when any seeded rate is more than
60 days old.

The OCR runtime uses Tesseract.js and Tesseract.js Core under Apache-2.0; their
licenses are copied into `public/tesseract` during setup/build. The English model is
from [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) and its license
is included beside the model.

## Start the app

```bash
pnpm dev
```

## Commands

- `pnpm dev` - start the development server
- `pnpm build:pwa` - create a PWA production build
- `pnpm lint` - lint the repository
- `pnpm type-check` - run strict TypeScript checks
- `pnpm test` - run Vitest unit, property, API, and real OCR image integration tests.
  Tests that need real Postgres are skipped unless `TEST_DATABASE_URL` points at a local,
  migrated database
- `pnpm test:coverage` - run the tests with the coverage thresholds CI enforces
- `pnpm test:e2e` - build the PWA and run Playwright journeys on port 3100 (`E2E_PORT`). Uses a local
  database (`E2E_DATABASE_URL`, default: the Docker Compose one) and session tokens signed
  with a key made for the run, so it never touches your database or Clerk application
- `pnpm test:smoke` - check a live site (`SMOKE_URL`); see [docs/deploy.md](docs/deploy.md)
- `pnpm test:lighthouse` - check performance and accessibility of the last
  `pnpm build:pwa` (needs Chrome)
- `pnpm rates:check` - fail when a seeded investment rate is older than 60 days
- `pnpm vapid:generate` - create a VAPID key pair for push reminders
- `pnpm db:migrate` - create and apply Prisma migrations
- `pnpm db:seed` - seed categories and a sample user
- `pnpm db:seed:demo` - create or reset the public demo account: a PS5 goal, a flat group
  and 30 bills

## Security

Every response carries a Content Security Policy and related headers
(`src/lib/security-headers.ts`). Creating bills is limited to 200 per user in ten minutes,
counted in Postgres (`src/lib/rate-limit.ts`), online and through sync; Clerk limits
sign-in attempts. `src/app/api/authz.matrix.test.ts` calls every API route as the owner,
another user and a signed-out visitor, and fails when a new route is not in it.

Deploying is described in [docs/deploy.md](docs/deploy.md), and known limits in
[docs/known-issues.md](docs/known-issues.md).

## Architecture

- `src/app` contains App Router pages and API routes.
- `src/components` contains reusable UI components.
- `src/lib` contains shared money, auth, database, OCR, categorization, split, and planner logic.
- `prisma` contains the database schema and seed script.
- `e2e` contains browser journeys.

Money values are stored and calculated as integer paise; the UI formats paise for display.
