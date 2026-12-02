import Link from "next/link";
import type { ReactNode } from "react";
import type {
  Cadence,
  GstSummary,
  PriceWatch,
  RecurringRadar,
} from "@/lib/insights";
import { formatRupees } from "@/lib/money";
import { Amount } from "../amount";
import { Sparkline } from "./sparkline";

const shortDate = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const monthName = new Intl.DateTimeFormat("en-IN", {
  month: "short",
  timeZone: "UTC",
});
/** Estimates read better in whole rupees. */
const approxRupees = (paise: bigint) =>
  formatRupees(((paise + 50n) / 100n) * 100n);

const formatDate = (date: string) =>
  shortDate.format(new Date(`${date}T00:00:00Z`));

function signed(percent: number) {
  const rounded = Math.round(percent * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${rounded}%`;
}

function Section({
  id,
  eyebrow,
  title,
  order,
  children,
}: {
  id: string;
  eyebrow: string;
  title: string;
  /** Staggers the entrance: 1, 2 or 3. */
  order: 1 | 2 | 3;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className={`enter enter-${order} border-t pt-10 first:border-t-0 first:pt-0`}
    >
      <p className="section-label flex items-center gap-2">
        <span aria-hidden="true" className="accent-tick" />
        {eyebrow}
      </p>
      <h2 className="mt-2 font-heading text-2xl font-semibold" id={id}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="mt-4 max-w-prose text-sm leading-relaxed text-muted-foreground">
      {children}
    </p>
  );
}

function BigFigure({ value, note }: { value: ReactNode; note: ReactNode }) {
  return (
    <div className="mt-5">
      <p className="display-number text-[3.25rem]">{value}</p>
      <p className="mt-3 max-w-prose text-sm leading-relaxed text-muted-foreground">
        {note}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------

const SHOWN_PRICES = 6;

function PriceRow({ item }: { item: PriceWatch["items"][number] }) {
  const rising = item.changePercent > 0;
  return (
    <li className="flex items-center gap-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{item.name}</p>
        <p className="text-sm text-muted-foreground tabular-nums">
          {formatRupees(item.firstPaise)} → {formatRupees(item.latestPaise)}
          <span className="text-xs"> · since {formatDate(item.firstDate)}</span>
        </p>
      </div>
      <Sparkline
        rising={rising}
        values={item.history.map(({ unitPricePaise }) =>
          Number(unitPricePaise),
        )}
      />
      <p
        className={`w-16 text-right font-semibold tabular-nums ${
          rising
            ? "text-destructive"
            : item.changePercent < 0
              ? "text-ink"
              : "text-muted-foreground"
        }`}
      >
        {signed(item.changePercent)}
      </p>
    </li>
  );
}

export function PriceWatchSection({ watch }: { watch: PriceWatch }) {
  const { basketChangePercent, annualPercent } = watch;
  // Unchanged prices still count in the basket, but a row saying 0% is noise.
  const moved = watch.items.filter(({ changePercent }) => changePercent !== 0);
  const items = moved.length ? moved : watch.items;
  return (
    <Section
      order={1}
      eyebrow="Personal inflation"
      id="inflation"
      title="What your usual things cost now"
    >
      {basketChangePercent === null ? (
        <Empty>
          Scan bills with their items and buy the same things again a couple of
          weeks apart. MoneyX then shows how their prices move. It works out
          your own inflation from what you actually buy, not a national average.
        </Empty>
      ) : (
        <>
          <BigFigure
            value={signed(basketChangePercent)}
            note={
              <>
                {basketChangePercent >= 0 ? "more" : "less"} for the same{" "}
                {watch.trackedItems === 1
                  ? "item"
                  : `${watch.trackedItems} items`}{" "}
                than when you first bought them
                {annualPercent !== null ? (
                  <>
                    , about{" "}
                    <strong className="font-semibold text-foreground">
                      {signed(annualPercent)} a year
                    </strong>
                  </>
                ) : null}
                .
              </>
            }
          />
          <ul className="mt-4 divide-y">
            {items.slice(0, SHOWN_PRICES).map((item) => (
              <PriceRow item={item} key={item.key} />
            ))}
          </ul>
          {items.length > SHOWN_PRICES ? (
            <details className="group">
              <summary className="py-2 text-sm font-medium underline underline-offset-4">
                {items.length - SHOWN_PRICES} more items
              </summary>
              <ul className="divide-y">
                {items.slice(SHOWN_PRICES).map((item) => (
                  <PriceRow item={item} key={item.key} />
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------------------

const cadenceLabel: Record<Cadence, string> = {
  weekly: "Weekly",
  monthly: "Monthly",
  quarterly: "Every 3 months",
  yearly: "Yearly",
  regular: "Regular",
};

function dueText(days: number) {
  if (days < 0) return `${-days} ${days === -1 ? "day" : "days"} late`;
  if (days === 0) return "due today";
  if (days === 1) return "due tomorrow";
  return `in ${days} days`;
}

const SHOWN_RECURRING = 6;

function RecurringRow({ item }: { item: RecurringRadar["items"][number] }) {
  const cadence =
    item.cadence === "regular"
      ? `Every ${item.intervalDays} days`
      : cadenceLabel[item.cadence];
  return (
    <li className="flex items-baseline gap-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{item.merchant}</p>
        <p className="text-sm text-muted-foreground">
          {cadence} · {item.occurrences} charges
          {item.active ? (
            <> · next {formatDate(item.nextDate)}</>
          ) : (
            <> · last {formatDate(item.lastDate)}</>
          )}
          {item.priceChangePercent !== null && item.priceChangePercent > 0 ? (
            <span className="text-destructive">
              {" "}
              · went up {signed(item.priceChangePercent)}
            </span>
          ) : null}
        </p>
      </div>
      <div className="text-right">
        <p className="font-semibold tabular-nums">
          {formatRupees(item.latestPaise)}
        </p>
        {item.cadence !== "monthly" && item.active ? (
          <p className="text-xs text-muted-foreground tabular-nums">
            {approxRupees(item.monthlyPaise)}/mo
          </p>
        ) : null}
      </div>
    </li>
  );
}

export function RecurringSection({ radar }: { radar: RecurringRadar }) {
  const active = radar.items.filter(({ active }) => active);
  const stopped = radar.items.filter(({ active }) => !active);
  return (
    <Section
      order={2}
      eyebrow="Repeat spends"
      id="recurring"
      title="What comes back every month"
    >
      {radar.items.length === 0 ? (
        <Empty>
          Nothing repeats yet. Once a subscription, rent, a gym or a milk
          delivery shows up on a schedule in your bills, it appears here with
          its next date. You get a reminder the day before it&apos;s charged.
        </Empty>
      ) : (
        <>
          <BigFigure
            value={<Amount paise={radar.monthlyPaise} showPaise={false} />}
            note={
              <>
                a month on {active.length} repeat{" "}
                {active.length === 1 ? "spend" : "spends"}, about{" "}
                <strong className="font-semibold text-foreground">
                  {approxRupees(radar.yearlyPaise)} a year
                </strong>
                .
              </>
            }
          />
          {radar.upcoming.length ? (
            <ul
              aria-label="Due this week"
              className="mt-5 flex flex-wrap gap-2"
            >
              {radar.upcoming.map((item) => (
                <li
                  className="rounded-full bg-accent px-3 py-1 text-sm text-accent-foreground"
                  key={item.key}
                >
                  <span className="font-medium">{item.merchant}</span>{" "}
                  {dueText(item.dueInDays)}
                </li>
              ))}
            </ul>
          ) : null}
          {active.length ? (
            <ul className="mt-4 divide-y">
              {active.slice(0, SHOWN_RECURRING).map((item) => (
                <RecurringRow item={item} key={item.key} />
              ))}
            </ul>
          ) : null}
          {active.length > SHOWN_RECURRING ? (
            <details className="border-t">
              <summary className="py-3 text-sm font-medium underline underline-offset-4">
                {active.length - SHOWN_RECURRING} more
              </summary>
              <ul className="divide-y">
                {active.slice(SHOWN_RECURRING).map((item) => (
                  <RecurringRow item={item} key={item.key} />
                ))}
              </ul>
            </details>
          ) : null}
          {stopped.length ? (
            <>
              <h3 className="mt-6 text-sm font-medium text-muted-foreground">
                Looks stopped
              </h3>
              <ul className="divide-y opacity-75">
                {stopped.map((item) => (
                  <RecurringRow item={item} key={item.key} />
                ))}
              </ul>
            </>
          ) : null}
        </>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------------------

export function GstSection({ gst }: { gst: GstSummary }) {
  const peak = gst.byMonth.reduce(
    (max, { paise }) => (paise > max ? paise : max),
    0n,
  );
  const topCategory = gst.byCategory[0]?.paise ?? 0n;
  return (
    <Section
      order={3}
      eyebrow={`GST · FY ${gst.financialYear}`}
      id="gst"
      title="Tax you paid without noticing"
    >
      {gst.totalPaise === 0n ? (
        <Empty>
          No GST on your bills this financial year yet. When a scanned bill
          lists CGST, SGST or IGST, MoneyX adds it up here and shows which
          categories it came from.
        </Empty>
      ) : (
        <>
          <BigFigure
            value={<Amount paise={gst.totalPaise} showPaise={false} />}
            note={
              <>
                in GST on {gst.billsWithGst} of {gst.billsInYear} bills since 1
                April
                {gst.effectiveRatePercent !== null ? (
                  <>
                    , an average of{" "}
                    <strong className="font-semibold text-foreground">
                      {gst.effectiveRatePercent}%
                    </strong>{" "}
                    on top of the price
                  </>
                ) : null}
                .
              </>
            }
          />
          <dl className="mt-5 grid grid-cols-3 gap-4">
            {(["cgst", "sgst", "igst"] as const).map((kind) => (
              <div key={kind}>
                <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  {kind}
                </dt>
                <dd className="mt-0.5 font-semibold tabular-nums">
                  {formatRupees(gst.byKind[kind])}
                </dd>
              </div>
            ))}
          </dl>

          <h3 className="mt-7 text-sm font-medium text-muted-foreground">
            By month
          </h3>
          <ol className="mt-3 flex h-28 items-end gap-1.5">
            {gst.byMonth.map(({ month, paise }) => {
              const height =
                peak > 0n ? Math.max(4, Number((paise * 100n) / peak)) : 4;
              return (
                <li
                  className="flex h-full flex-1 flex-col items-center justify-end gap-1"
                  key={month}
                >
                  <span className="sr-only">
                    {monthName.format(new Date(`${month}-01T00:00:00Z`))}:{" "}
                    {formatRupees(paise)}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`w-full rounded-t-md ${paise > 0n ? "bg-primary" : "bg-muted"}`}
                    style={{ height: `${height}%` }}
                  />
                  <span
                    aria-hidden="true"
                    className="text-[0.65rem] text-muted-foreground"
                  >
                    {monthName
                      .format(new Date(`${month}-01T00:00:00Z`))
                      .slice(0, 1)}
                  </span>
                </li>
              );
            })}
          </ol>

          <h3 className="mt-7 text-sm font-medium text-muted-foreground">
            Where it came from
          </h3>
          <ul className="mt-2 space-y-3">
            {gst.byCategory.slice(0, 6).map(({ name, paise }) => (
              <li key={name}>
                <div className="flex justify-between gap-3 text-sm">
                  <span>{name}</span>
                  <span className="font-medium tabular-nums">
                    {formatRupees(paise)}
                  </span>
                </div>
                <div
                  aria-hidden="true"
                  className="mt-1 h-1.5 rounded-full bg-muted"
                >
                  <div
                    className="h-full rounded-full bg-ink"
                    style={{
                      width: `${topCategory > 0n ? Number((paise * 100n) / topCategory) : 0}%`,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-xs leading-relaxed text-muted-foreground">
            From bills you scanned yourself. GST on personal spending usually
            can&apos;t be claimed back. This is to show where it goes, not tax
            advice.
          </p>
        </>
      )}
    </Section>
  );
}

export function InsightsIntro({ billCount }: { billCount: number }) {
  return (
    <p className="mt-1 text-sm text-muted-foreground">
      Worked out from {billCount} {billCount === 1 ? "bill" : "bills"} in the
      last 13 months.{" "}
      <Link
        className="font-medium text-foreground underline underline-offset-4"
        href="/bills"
      >
        Scan more bills
      </Link>{" "}
      to sharpen them.
    </p>
  );
}
