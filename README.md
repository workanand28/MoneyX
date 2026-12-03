<div align="center">

<img src="public/icon-192.png" alt="MoneyX logo" width="72" height="72" />

# MoneyX

**Spend clearly. Split fairly. Save on purpose.**

Bills, shared expenses and savings goals in one place, built for how money actually moves
between friends and flatmates in India.

[**Open the live app →**](https://money-x-five.vercel.app)

![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)
![React](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-38bdf8?logo=tailwindcss&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-Postgres-2d3748?logo=prisma)
![PWA](https://img.shields.io/badge/PWA-works_offline-5a0fc8?logo=pwa)

</div>

<p align="center">
  <img src="docs/screenshots/landing.png" alt="Landing page" width="200" />
  <img src="docs/screenshots/home.png" alt="Home overview with this cycle's spend" width="200" />
  <img src="docs/screenshots/insights.png" alt="Insights: personal inflation" width="200" />
  <img src="docs/screenshots/home-dark.png" alt="Home in dark mode" width="200" />
</p>

## Why MoneyX

Most expense apps either track your own spending or split bills with friends. MoneyX
does both, and works out what you **actually** spent: your share of every bill, not
the full bill you happened to pay. On top of that it reads your bills to tell you
things no bank statement can, such as how fast the prices of the things *you* buy are
rising.

## Features

### Bills without typing
- **Scan a bill with your camera.** OCR runs **on your phone** (Tesseract.js), so the
  photo never leaves the device. It also works offline.
- Merchant, date, items, taxes and total are read into a draft you can correct. GSTINs
  are validated, and you're warned if the items don't add up to the total.
- **Categories suggest themselves** from English and Hinglish keywords and remember
  your corrections per item and per merchant.
- Possible duplicate bills are caught before they're saved.

### Split fairly with flatmates
- Groups for flats, trips and friends, joined through signed invite links.
- Split **equally, by item, by shares or by percentage**. Tax, service charges and
  discounts are shared out in proportion to what each person ordered.
- **Rules for real life:** leave Rohan out of Alcohol, or split Housing 40/30/30.
- Every share is exact to the paisa, and the payer absorbs rounding.
- **Settle up over UPI** with a prefilled payment link. A payment only counts once
  **both** people confirm it.

### Insights only your bills can give
- **Your personal inflation rate:** the price change of the exact items you buy
  again and again, weighted by how much you spend on each.
- **Repeat-charge radar:** finds subscriptions and regular spends, flags price rises
  and charges that stopped, and reminds you the day before a renewal.
- **GST paid:** how much GST you paid this financial year, by month, category and
  rate.

### Save with a plan
- Goals by target date or monthly amount, with priorities and a progress ring.
- **Safe to spend per day**, after what your goals need from this month's income.
- **Can I afford this?** shows how a purchase would delay each goal, and which
  categories to trim to catch up.
- Educational FD, RD, T-bill and bond examples matched to each goal's timeline,
  with sources and rate dates.

### Month-end summary
- True Spend by category, top bills, the change from last cycle, who owes whom, and
  a suggested split of your surplus across goals.
- **Download or share it as a PDF.**
- A swipeable **Wrapped** story of the cycle.
- Billing cycles start on your chosen pay day and use Indian time (IST).

### Works like a native app
- **Installable PWA that works offline.** Bills and contributions made in airplane
  mode wait in an outbox and sync when you're back, without ever saving twice.
- Push reminders for the end of a cycle, planned goal contributions, money you owe
  and upcoming renewals.
- Light and dark themes, and an Android app wrapper (TWA).

<p align="center">
  <img src="docs/screenshots/bills.png" alt="Bills: capture a bill and search saved bills" width="240" />
  <img src="docs/screenshots/summary.png" alt="Month-end summary" width="240" />
  <img src="docs/screenshots/landing-dark.png" alt="Landing page in dark mode" width="240" />
</p>

## Tech stack

| Area | Built with |
| --- | --- |
| App | Next.js 16 (App Router, Cache Components), React 19, TypeScript (strict) |
| UI | Tailwind CSS 4, shadcn/ui, Lucide icons, Recharts |
| Data | PostgreSQL on Supabase, Prisma 6 with the `pg` driver adapter, Zod validation |
| Auth | Clerk |
| Offline | Serwist service worker, Dexie (IndexedDB) outbox |
| On-device OCR | Tesseract.js, served and cached by the app itself |
| Other | `@react-pdf/renderer` for PDFs, Web Push for reminders |
| Testing | Vitest (unit, property and API tests), Playwright (journeys and accessibility), Lighthouse CI |
| Hosting | Vercel (Singapore region, next to the database) |

### Built to be correct
- **Money is never a float.** Every amount is stored and calculated as integer paise.
- **Your data is yours.** Every API route checks ownership, and an authorization
  test matrix fails CI if a new route isn't covered. Row-level security is on for
  every table.
- **Safe under load.** Writes use serializable transactions, retries and syncs are
  idempotent by client ID, bill creation is rate-limited, and database connections
  are pooled for serverless. A load test script is included (`pnpm load:test`).
- **Strict security headers:** Content Security Policy, HSTS and frame blocking on
  every response.

## Getting started

**Prerequisites:** Node.js 22, pnpm, a PostgreSQL database (Supabase, or Docker for
local use) and a Clerk application.

```bash
git clone https://github.com/workanand28/MoneyX.git
cd MoneyX
pnpm install

cp .env.example .env               # then fill in the values below
pnpm db:generate
pnpm exec prisma migrate deploy
pnpm db:seed                       # categories and a sample user
pnpm db:seed:demo                  # optional: a demo account with six months of bills

pnpm dev                           # http://localhost:3000
```

To run Postgres locally instead of Supabase, start it with `docker compose up -d postgres`
and set both database URLs to `postgresql://moneyx:moneyx-local@localhost:5432/moneyx`.

### Environment variables

| Variable | What it's for |
| --- | --- |
| `DATABASE_URL` | Postgres for app traffic (Supabase transaction pooler, port 6543) |
| `DIRECT_URL` | Postgres for migrations (Supabase session pooler, port 5432) |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk sign-in |
| `INVITE_TOKEN_SECRET` | Signs group invite links (32+ random characters) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Push reminders (`pnpm vapid:generate`) |
| `CRON_SECRET` | Protects the daily reminders endpoint |

Never commit `.env` or `.env.local`. They're already in `.gitignore`.

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the development server |
| `pnpm build:pwa` | Production build with the service worker |
| `pnpm lint` / `pnpm type-check` | ESLint and strict TypeScript checks |
| `pnpm test` | Unit, property, API and OCR tests (Vitest) |
| `pnpm test:e2e` | Playwright journeys against a local build and database |
| `pnpm test:smoke` | Check a live deployment (`SMOKE_URL=...`) |
| `pnpm load:test` | Load test a local production build with many virtual users |
| `pnpm db:seed:demo` | Create or reset the demo account |

## Project structure

```text
src/
  app/          pages and API routes (App Router)
    (app)/      signed-in screens: home, bills, groups, goals, insights, summary, wrapped
    api/        REST endpoints, all session- and ownership-checked
  components/   UI components
  lib/          money, cycles, OCR, splitting, planner, insights, sync, push
prisma/         schema, migrations and seed scripts
e2e/            Playwright journeys
docs/           deployment guide, technical notes, known issues
android/        Android TWA wrapper
```

## Deployment

MoneyX is deployed on Vercel. Every push to `main` deploys to production. Database
migrations, Clerk production setup and the reminders cron are covered in
[docs/deploy.md](docs/deploy.md).

## More documentation

- [Technical notes](docs/technical-notes.md): how OCR, offline sync, splitting, the
  planner and the security model work.
- [Deployment guide](docs/deploy.md)
- [Known issues](docs/known-issues.md)

## Author

Built by **Anand Raj** · [@workanand28](https://github.com/workanand28)

> Investment figures in MoneyX are educational estimates. MoneyX does not offer or
> execute investments.
