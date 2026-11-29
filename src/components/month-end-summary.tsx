import type { ReactNode } from "react";
import { formatRupees } from "@/lib/money";
import { formatChange, type MonthEndSummary } from "@/lib/summary";
import { Amount } from "./amount";
import { SummaryActions } from "./summary-actions";

const section = "enter enter-2";
const heading = "section-label flex items-center gap-2";

/** The coloured tick in front of every section label. */
function Tick({ warm = false }: { warm?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`h-1 w-4 rounded-full ${warm ? "bg-warm" : "bg-ink"}`}
    />
  );
}

const shortDate = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/** A figure in the hero: quiet label, confident number. */
function Stat({
  label,
  value,
  note,
}: {
  label: string;
  value: ReactNode;
  note?: string;
}) {
  return (
    <div>
      <dt className="hero-muted text-xs">{label}</dt>
      <dd className="display-number mt-2 text-[1.65rem]">{value}</dd>
      {note ? <dd className="hero-muted mt-1 text-xs">{note}</dd> : null}
    </div>
  );
}

function ProgressRing({ name, percent }: { name: string; percent: number }) {
  const shown = Math.min(100, percent);
  return (
    <div
      aria-label={`${name} progress`}
      aria-valuemax={100}
      aria-valuemin={0}
      aria-valuenow={Math.floor(shown)}
      className="relative size-14 shrink-0"
      role="progressbar"
    >
      <svg aria-hidden="true" className="-rotate-90" viewBox="0 0 36 36">
        <circle
          cx="18"
          cy="18"
          fill="none"
          r="15.9155"
          className="stroke-muted"
          strokeWidth="2.5"
        />
        {shown > 0 ? (
          <circle
            cx="18"
            cy="18"
            fill="none"
            r="15.9155"
            stroke="var(--ink)"
            strokeDasharray={`${shown} 100`}
            strokeLinecap="round"
            strokeWidth="2.5"
          />
        ) : null}
      </svg>
      <span className="absolute inset-0 grid place-items-center text-xs font-semibold tabular-nums">
        {/* Rounds down, so a goal reads 100% only once it is reached. */}
        {Math.floor(shown)}%
      </span>
    </div>
  );
}

/** Share of `max`, in percent, for a bar's width or a marker's position. */
function share(amount: bigint, max: bigint) {
  return max > 0n ? Number((amount * 1000n) / max) / 10 : 0;
}

/**
 * Each category with this cycle's amount and a slim bar; a tick on the bar
 * marks last cycle, so one row answers "how much, and is it more than usual".
 */
function CategoryBreakdown({ rows }: { rows: MonthEndSummary["byCategory"] }) {
  const shown = rows.filter(
    ({ amountPaise, previousAmountPaise }) =>
      amountPaise > 0n || previousAmountPaise > 0n,
  );
  const spent = shown
    .filter(({ amountPaise }) => amountPaise > 0n)
    .sort((a, b) => (b.amountPaise > a.amountPaise ? 1 : -1));
  const quiet = shown.filter(({ amountPaise }) => amountPaise === 0n);
  const max = shown.reduce(
    (top, { amountPaise, previousAmountPaise }) =>
      [top, amountPaise, previousAmountPaise].reduce((a, b) => (b > a ? b : a)),
    0n,
  );

  return (
    <>
      <p
        aria-hidden="true"
        className="mt-4 flex items-center gap-4 text-xs text-muted-foreground"
      >
        <span className="flex items-center gap-1.5">
          <span className="h-1.5 w-3 rounded-full bg-ink" />
          This cycle
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-0.5 rounded-full bg-foreground/45" />
          Last cycle
        </span>
      </p>
      <ul className="row-list mt-2">
        {spent.map((row) => (
          <li className="py-3.5" key={row.name}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-medium">{row.name}</span>
              <Amount className="font-semibold" paise={row.amountPaise} />
            </div>
            <div aria-hidden="true" className="relative mt-2 h-1.5">
              <div className="absolute inset-0 rounded-full bg-muted" />
              <div
                className="absolute inset-y-0 left-0 rounded-full bg-ink"
                style={{
                  width: `${Math.max(1.5, share(row.amountPaise, max))}%`,
                }}
              />
              {row.previousAmountPaise > 0n ? (
                <div
                  className="absolute -top-1 h-3.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground/45"
                  style={{ left: `${share(row.previousAmountPaise, max)}%` }}
                />
              ) : null}
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
              Last cycle: {formatRupees(row.previousAmountPaise)}
            </p>
          </li>
        ))}
      </ul>
      {quiet.length ? (
        <details className="group mt-1 border-t">
          <summary className="flex items-center justify-between py-3.5 text-sm text-muted-foreground">
            <span>
              {quiet.length} {quiet.length === 1 ? "category" : "categories"}{" "}
              with no spend yet
            </span>
            <span
              aria-hidden="true"
              className="text-xs transition-transform group-open:rotate-180"
            >
              ▾
            </span>
          </summary>
          <ul className="row-list pb-1">
            {quiet.map((row) => (
              <li
                className="flex justify-between gap-3 py-2.5 text-sm text-muted-foreground"
                key={row.name}
              >
                <span>{row.name}</span>
                <span className="tabular-nums">
                  Last cycle: {formatRupees(row.previousAmountPaise)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

function DebtList({
  title,
  rows,
  warm = false,
}: {
  title: string;
  rows: MonthEndSummary["owedToYou"];
  warm?: boolean;
}) {
  return (
    <section>
      <h2 className={heading}>
        <Tick warm={warm} />
        {title}
      </h2>
      {rows.length ? (
        <ul className="row-list mt-3">
          {rows.map((row) => (
            <li
              className="flex items-center justify-between gap-3 py-3"
              key={row.userId}
            >
              <span className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="icon-well size-8 text-xs font-semibold"
                >
                  {row.name.slice(0, 1).toUpperCase()}
                </span>
                {row.name}
              </span>
              <Amount
                className={`font-semibold ${warm ? "text-warm-ink" : "text-ink"}`}
                paise={row.amountPaise}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">Nothing to settle.</p>
      )}
    </section>
  );
}

export function MonthEndSummary({
  summary,
  dashboard = false,
}: {
  summary: MonthEndSummary;
  dashboard?: boolean;
}) {
  const daysLeft = summary.daysLeftInCycle;
  const down = summary.changePercent !== null && summary.changePercent < 0;

  return (
    <div className="mt-6 space-y-12">
      <section aria-label="True Spend" className="hero-ink enter p-6 sm:p-8">
        <p className="section-label hero-muted">
          {summary.isCurrentCycle ? "This cycle" : "Cycle"} ·{" "}
          {summary.cycleLabel}
        </p>
        <p className="display-number mt-4 text-[3.25rem] sm:text-7xl">
          <Amount paise={summary.spendPaise} />
        </p>
        <p className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-sm">
          {summary.changePercent === null ||
          summary.changePercent === 0 ? null : (
            <span
              aria-hidden="true"
              className={down ? "hero-strong" : "text-[#f6bb86]"}
            >
              {down ? "↓" : "↑"}
            </span>
          )}
          <span className="hero-muted">
            {formatChange(summary.changePercent)}
            {summary.changePercent === null
              ? null
              : ` (${formatRupees(summary.previousSpendPaise)})`}
          </span>
        </p>
        <dl className="hero-rule mt-7 grid grid-cols-2 gap-x-6 gap-y-6 border-t pt-6 sm:grid-cols-4">
          <Stat label="Income" value={<Amount paise={summary.incomePaise} />} />
          <Stat
            label="Surplus"
            value={<Amount paise={summary.surplusPaise} />}
          />
          {dashboard ? (
            <>
              <Stat
                label="Days left in cycle"
                value={`${daysLeft} ${daysLeft === 1 ? "day" : "days"}`}
                note="including today"
              />
              <Stat
                label="Safe to spend per day"
                value={
                  <span className="hero-strong">
                    <Amount paise={summary.safeToSpendPerDayPaise} />
                  </span>
                }
                {...(summary.reservedForGoalsPaise > 0n
                  ? {
                      note: `after ${formatRupees(summary.reservedForGoalsPaise)} for goals`,
                    }
                  : {})}
              />
            </>
          ) : null}
        </dl>
      </section>

      <section className={section}>
        <h2 className={heading}>
          <Tick />
          Spend by category
        </h2>
        {summary.byCategory.length ? (
          <CategoryBreakdown rows={summary.byCategory} />
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            No spending this cycle.
          </p>
        )}
      </section>

      <section className={section}>
        <h2 className={heading}>
          <Tick warm />
          {dashboard ? "Goals" : "Goals and suggested surplus split"}
        </h2>
        {summary.goals.length ? (
          <>
            <ul className="row-list mt-3">
              {summary.goals.map((goal) => (
                <li className="flex items-center gap-4 py-3.5" key={goal.id}>
                  <ProgressRing
                    name={goal.name}
                    percent={goal.progressPercent}
                  />
                  <div className="min-w-0 text-sm">
                    <p className="text-base font-semibold">{goal.name}</p>
                    <p className="text-muted-foreground tabular-nums">
                      {formatRupees(goal.savedPaise)} of{" "}
                      {formatRupees(goal.targetPaise)}
                    </p>
                    {dashboard ? null : (
                      <p className="text-muted-foreground">
                        Suggested from surplus:{" "}
                        {formatRupees(goal.suggestedPaise)}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {dashboard ? null : (
              <p className="mt-4 border-t pt-3 text-xs text-muted-foreground">
                Already saved to goals this cycle:{" "}
                {formatRupees(summary.contributedPaise)}. Left after the
                suggestion: {formatRupees(summary.unallocatedPaise)}.
              </p>
            )}
          </>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            Add a goal to see progress here.
          </p>
        )}
      </section>

      {dashboard ? null : (
        <section className={section}>
          <h2 className={heading}>
            <Tick />
            Top 5 bills
          </h2>
          {summary.topBills.length ? (
            <ol className="row-list mt-3">
              {summary.topBills.map((bill, index) => (
                <li
                  className="flex items-center justify-between gap-3 py-3 text-sm"
                  key={bill.id}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="w-4 text-xs font-semibold text-muted-foreground tabular-nums"
                    >
                      {index + 1}
                    </span>
                    <span className="min-w-0 truncate">
                      {bill.merchant}
                      <span className="ml-2 text-xs text-muted-foreground">
                        {shortDate.format(
                          new Date(`${bill.billDate}T00:00:00.000Z`),
                        )}
                      </span>
                    </span>
                  </span>
                  <span className="font-medium tabular-nums">
                    {formatRupees(bill.amountPaise)}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">
              No bills this cycle.
            </p>
          )}
        </section>
      )}

      <div className="enter enter-3 grid gap-12 sm:grid-cols-2 sm:gap-8">
        <DebtList rows={summary.owedToYou} title="Money owed to you" />
        <DebtList rows={summary.owedByYou} title="Money you owe" warm />
      </div>

      {dashboard ? null : (
        <SummaryActions
          cycleKey={summary.cycleKey}
          shareText={`True Spend ${formatRupees(summary.spendPaise)} · Surplus ${formatRupees(summary.surplusPaise)} (${summary.cycleLabel})`}
        />
      )}
    </div>
  );
}
