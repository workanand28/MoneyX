import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { MonthEndSummary } from "@/components/month-end-summary";
import { auth } from "@/lib/auth";
import { SIGN_IN_PATH } from "@/lib/auth-paths";
import { shiftCycleKey } from "@/lib/cycle";
import { loadMonthEndSummary } from "@/lib/summary-data";
import { summaryQuerySchema } from "@/lib/summary-query";

export default async function SummaryPage({
  searchParams,
}: {
  searchParams: Promise<{ cycle?: string | string[] }>;
}) {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect(SIGN_IN_PATH);

  const { cycle } = await searchParams;
  const query = summaryQuerySchema.safeParse({ cycle });
  const cycleKey = query.success ? query.data.cycle : undefined;
  const summary = await loadMonthEndSummary(session.user.id, {
    ...(cycleKey ? { cycleKey } : {}),
  });
  if (!summary) redirect("/onboarding");

  const stepClass =
    "pressable inline-flex h-10 shrink-0 items-center gap-1 rounded-full px-3 text-sm font-medium whitespace-nowrap hover:bg-secondary";
  return (
    <main className="mx-auto max-w-3xl px-5 pt-7 pb-10 sm:px-6">
      <header className="enter">
        <h1 className="font-heading text-[2.15rem] leading-tight font-bold sm:text-[2.5rem]">
          Month-end summary
        </h1>
        <p className="mt-2 max-w-prose text-sm text-muted-foreground">
          True Spend counts only your share of each bill, so it matches the
          cycle total on your Bills list.
        </p>
        <Link
          className="pressable mt-4 inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground"
          href={`/wrapped?cycle=${summary.cycleKey}`}
        >
          See Wrapped
        </Link>
      </header>
      <nav
        aria-label="Cycle"
        className="enter enter-1 mt-6 flex items-center justify-between gap-2 border-y py-1.5"
      >
        <Link
          className={stepClass}
          href={`/summary?cycle=${shiftCycleKey(summary.cycleKey, -1)}`}
        >
          <ChevronLeft aria-hidden="true" size={16} />
          Previous cycle
        </Link>

        {summary.isCurrentCycle ? null : (
          <Link
            className={stepClass}
            href={`/summary?cycle=${shiftCycleKey(summary.cycleKey, 1)}`}
          >
            Next cycle
            <ChevronRight aria-hidden="true" size={16} />
          </Link>
        )}
      </nav>
      <MonthEndSummary summary={summary} />
    </main>
  );
}
