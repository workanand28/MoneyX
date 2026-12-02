import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { ShareButton } from "@/components/share-button";
import { StoryDeck } from "@/components/story-deck";
import { auth } from "@/lib/auth";
import { SIGN_IN_PATH } from "@/lib/auth-paths";
import { shiftCycleKey } from "@/lib/cycle";
import { formatRupees } from "@/lib/money";
import { formatChange } from "@/lib/summary";
import { loadWrapped } from "@/lib/summary-data";
import { summaryQuerySchema } from "@/lib/summary-query";
import { wrappedShareText } from "@/lib/wrapped";

type Tone = "forest" | "lime" | "plain";

const tones: Record<Tone, string> = {
  forest: "hero-ink text-[#eef8e4] [--muted-text:#b9d6a3] [--strong:#9fe870]",
  lime: "bg-[#9fe870] text-[#163300] [--muted-text:#2f5a12] [--strong:#163300]",
  plain:
    "bg-secondary text-foreground [--muted-text:var(--muted-foreground)] [--strong:var(--foreground)]",
};

/** One story card. Solid colours, so contrast is easy to check. */
function Slide({
  tone,
  label,
  children,
}: {
  tone: Tone;
  label: string;
  children: ReactNode;
}) {
  return (
    <article
      className={`flex min-h-[25rem] flex-col justify-between rounded-[1.75rem] p-7 ${tones[tone]}`}
    >
      <p className="text-xs font-semibold tracking-[0.14em] text-[var(--muted-text)] uppercase">
        {label}
      </p>
      <div>{children}</div>
      <p className="text-xs text-[var(--muted-text)]">MoneyX Wrapped</p>
    </article>
  );
}

const big = "display-number text-6xl text-[var(--strong)]";

export default async function WrappedPage({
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
  const wrapped = await loadWrapped(session.user.id, {
    ...(cycleKey ? { cycleKey } : {}),
  });
  if (!wrapped) redirect("/onboarding");

  return (
    <main className="mx-auto max-w-3xl px-5 pt-7 pb-10 sm:px-6">
      <header className="mx-auto mb-5 max-w-md">
        <h1 className="enter font-heading text-[2.5rem] leading-tight font-bold">
          Wrapped
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {wrapped.cycleLabel}
          {wrapped.isCurrentCycle ? " · so far" : ""}
        </p>
      </header>

      <StoryDeck key={wrapped.cycleKey} label="MoneyX Wrapped stories">
        <Slide label="Your money persona" tone="forest">
          <h2 className="font-heading text-5xl leading-[1.05] font-bold tracking-tight text-[var(--strong)]">
            {wrapped.persona.title}
          </h2>
          <p className="mt-4 max-w-xs text-lg">{wrapped.persona.tagline}</p>
        </Slide>

        <Slide label="You spent" tone="lime">
          <h2 className="sr-only">True Spend</h2>
          <p className={big}>{formatRupees(wrapped.spendPaise)}</p>
          <p className="mt-3 text-lg">
            {wrapped.billCount} {wrapped.billCount === 1 ? "bill" : "bills"}{" "}
            over {wrapped.daysCounted} days, about{" "}
            {formatRupees(wrapped.averagePerDayPaise)} a day.
          </p>
          <p className="mt-6 inline-flex rounded-full bg-[#163300] px-3 py-1 text-sm font-medium text-[#9fe870]">
            {formatChange(wrapped.changePercent)}
          </p>
        </Slide>

        <Slide label="Days without spending" tone="plain">
          <h2 className="sr-only">No-spend days</h2>
          <p className={big}>{wrapped.noSpendDays}</p>
          <p className="mt-2 text-lg text-muted-foreground">
            of {wrapped.daysCounted} days had no spending
          </p>
          <dl className="mt-8 grid grid-cols-2 divide-x border-t pt-5">
            <div className="pr-4">
              <dt className="text-sm text-muted-foreground">Longest streak</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">
                {wrapped.longestNoSpendStreak}{" "}
                {wrapped.longestNoSpendStreak === 1 ? "day" : "days"}
              </dd>
            </div>
            <div className="pl-4">
              <dt className="text-sm text-muted-foreground">Current streak</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">
                {wrapped.currentNoSpendStreak}{" "}
                {wrapped.currentNoSpendStreak === 1 ? "day" : "days"}
              </dd>
            </div>
          </dl>
        </Slide>

        <Slide label="Where it went" tone="plain">
          <h2 className="sr-only">Top category and biggest bill</h2>
          {wrapped.topCategory ? (
            <>
              <p className="display-number text-5xl">
                {wrapped.topCategory.name}
              </p>
              <p className="mt-2 text-lg text-muted-foreground">
                {wrapped.topCategory.percent}% of your spending ·{" "}
                {formatRupees(wrapped.topCategory.amountPaise)}
              </p>
            </>
          ) : (
            <p className="text-3xl font-semibold">Nothing spent yet</p>
          )}
          <dl className="mt-8 space-y-4 border-t pt-5">
            {wrapped.biggestBill ? (
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-sm text-muted-foreground">Biggest bill</dt>
                <dd className="text-right">
                  <span className="font-semibold">
                    {wrapped.biggestBill.merchant}
                  </span>{" "}
                  <span className="tabular-nums text-muted-foreground">
                    {formatRupees(wrapped.biggestBill.amountPaise)}
                  </span>
                </dd>
              </div>
            ) : null}
            {wrapped.busiestWeekday ? (
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-sm text-muted-foreground">Busiest day</dt>
                <dd className="font-semibold">{wrapped.busiestWeekday.name}</dd>
              </div>
            ) : null}
          </dl>
        </Slide>

        <Slide label="Money score" tone="forest">
          <h2 className="sr-only">Money score</h2>
          <p className="flex items-baseline gap-2">
            <span className="text-8xl font-semibold tracking-tight tabular-nums text-[var(--strong)]">
              {wrapped.vibeScore}
            </span>
            <span className="text-xl text-[var(--muted-text)]">/100</span>
          </p>
          <p className="mt-2 text-2xl font-semibold">{wrapped.vibeLabel}</p>
          <p className="mt-2 text-[var(--muted-text)]">
            {wrapped.savingsRatePercent === null
              ? "Add your income to score your savings."
              : `You kept ${wrapped.savingsRatePercent}% of your income (${formatRupees(wrapped.surplusPaise)}).`}
          </p>
          <div className="mt-7">
            <ShareButton
              text={wrappedShareText(wrapped)}
              title="My MoneyX Wrapped"
            />
          </div>
        </Slide>
      </StoryDeck>

      <nav
        aria-label="Wrapped cycle"
        className="mx-auto mt-6 flex max-w-md items-center justify-between gap-2 border-y py-1.5 text-sm"
      >
        <Link
          className="pressable inline-flex h-10 items-center rounded-full px-3 font-medium whitespace-nowrap hover:bg-secondary"
          href={`/wrapped?cycle=${shiftCycleKey(wrapped.cycleKey, -1)}`}
        >
          <span aria-hidden="true" className="mr-1">
            ‹
          </span>
          Previous cycle
        </Link>
        {wrapped.isCurrentCycle ? null : (
          <Link
            className="pressable inline-flex h-10 items-center rounded-full px-3 font-medium whitespace-nowrap hover:bg-secondary"
            href={`/wrapped?cycle=${shiftCycleKey(wrapped.cycleKey, 1)}`}
          >
            Next cycle
          </Link>
        )}
      </nav>
    </main>
  );
}
