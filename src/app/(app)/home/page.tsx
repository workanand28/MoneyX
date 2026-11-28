import Link from "next/link";
import {
  ChevronRight,
  RotateCcw,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { MonthEndSummary } from "@/components/month-end-summary";
import { PwaInstallPrompt } from "@/components/pwa-install-prompt";
import { PushReminders } from "@/components/push-reminders";
import { auth } from "@/lib/auth";
import { SIGN_IN_PATH } from "@/lib/auth-paths";
import { loadMonthEndSummary } from "@/lib/summary-data";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";

/** "Good morning" by the clock in India, where every cycle is counted. */
function greeting(now = new Date()) {
  const hour = Number(
    new Intl.DateTimeFormat("en-IN", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: "Asia/Kolkata",
    }).format(now),
  );
  if (hour < 5) return "Good evening";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function ExploreLink({
  href,
  icon: Icon,
  title,
  body,
}: {
  href: string;
  icon: LucideIcon;
  title: string;
  body: string;
}) {
  return (
    <li>
      <Link
        className="group pressable -mx-2 flex items-center gap-4 rounded-2xl px-2 py-4 hover:bg-secondary/60"
        href={href}
      >
        <span aria-hidden="true" className="icon-well">
          <Icon size={18} strokeWidth={1.9} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{title}</span>
          <span className="block text-sm text-muted-foreground">{body}</span>
        </span>
        <ChevronRight
          aria-hidden="true"
          className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
          size={18}
        />
      </Link>
    </li>
  );
}

export default async function HomePage() {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect(SIGN_IN_PATH);
  const summary = await loadMonthEndSummary(session.user.id);
  if (!summary) redirect("/onboarding");

  return (
    <main className="mx-auto max-w-3xl px-5 pt-7 pb-10 sm:px-6">
      <p className="enter text-sm text-muted-foreground">
        {greeting()}, {session.user.name.split(" ")[0]}
      </p>
      <h1 className="enter mt-1 font-heading text-[2.5rem] leading-tight font-bold">
        <span className="sr-only">MoneyX </span>
        <span aria-hidden="true">Overview</span>
        <span className="sr-only">dashboard</span>
      </h1>
      <MonthEndSummary dashboard summary={summary} />

      <section aria-labelledby="explore" className="enter enter-3 mt-12">
        <h2 className="section-label flex items-center gap-2" id="explore">
          <span aria-hidden="true" className="h-1 w-4 rounded-full bg-ink" />
          Explore
        </h2>
        <ul className="row-list mt-2">
          <ExploreLink
            body="Where it went, your streaks and your score"
            href="/wrapped"
            icon={RotateCcw}
            title="Your Wrapped so far"
          />
          <ExploreLink
            body="Your own inflation, repeat spends and GST paid"
            href="/insights"
            icon={Sparkles}
            title="Insights from your bills"
          />
        </ul>
      </section>

      <div className="mt-10 space-y-5">
        <PushReminders />
        <PwaInstallPrompt />
      </div>
    </main>
  );
}
