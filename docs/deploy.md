# Production deploy

1. **Database.** In the production Supabase project, with its URLs in the environment:

   ```bash
   pnpm exec prisma migrate deploy
   pnpm db:seed
   pnpm db:seed:demo
   ```

2. **Clerk.** Create a production instance, add your domain's DNS records, and add your own
   Google OAuth credentials. Create a user with the email `demo@moneyx.app` for the public
   demo account; signing in as it opens the demo data.
3. **Vercel.** Import the repository and set, for Production:
   `DATABASE_URL`, `DIRECT_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`,
   `INVITE_TOKEN_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`,
   `CRON_SECRET`. The Content Security Policy is built from the Clerk publishable key, so
   redeploy after changing it.
4. **GitHub secrets.** `APP_URL` and `CRON_SECRET` for the daily reminders;
   `SMOKE_CLERK_SECRET_KEY` and `SMOKE_DEMO_EMAIL` for the signed-in smoke test.
5. **Check it.** The smoke workflow runs after each deployment, or by hand:

   ```bash
   SMOKE_URL=https://your-app.example pnpm test:smoke
   ```

6. **On a phone.** Install it, turn on reminders, add a bill in airplane mode and
   reconnect.

The public demo is shared by everyone who uses it. Run `pnpm db:seed:demo` to reset it; it
replaces only the demo account's own records.

## Speed

- **Region.** `vercel.json` runs functions in `sin1` (Singapore), next to the Supabase
  database in `ap-southeast-1`. If the database moves, move `regions` with it: every page
  makes two or three database round trips, and each one crosses that distance.
- **Database driver.** `src/lib/prisma.ts` talks to Postgres through `@prisma/adapter-pg`.
  Prisma's own engine needs `pgbouncer=true` behind Supabase's transaction pooler and then
  takes about four round trips per query; the adapter takes one. Measured from India:
  ~440 ms → ~85 ms per query, and ~1 s → ~0.1 s for a bill list with items. Keep
  `DATABASE_URL` on the transaction pooler (port 6543).
- **Nested reads** use SQL joins (`relationJoins` in `prisma/schema.prisma`), one query
  instead of one per relation.
- `DATABASE_POOL_MAX` (default 5) caps connections per server instance.
  `PRISMA_LOG_QUERIES=1` prints every query in development.
- `next dev` compiles each page on first visit and never prefetches, so moving between
  tabs is slow there. Judge speed with `pnpm build:pwa && pnpm start`.

## Opening the development server on a phone

1. Same Wi-Fi as the computer. Run `pnpm dev` and open `http://<computer's IP>:3000`
   (`ipconfig` shows the IPv4 address). Allow Node through the Windows firewall on
   private networks if the phone cannot connect.
2. Private addresses (`192.168.*`, `10.*`, `172.16–31.*`) are listed in
   `allowedDevOrigins` in `next.config.ts`; without that, Next.js blocks its scripts and the
   page never becomes interactive.
3. Over plain HTTP a phone browser turns off the camera, the service worker, install and
   push. For those, use HTTPS: a tunnel such as
   `cloudflared tunnel --url http://localhost:3000`, or a Vercel Preview deployment.
