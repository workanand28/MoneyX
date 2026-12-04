import { Lightbulb } from "lucide-react";
import { formatRupees } from "@/lib/money";
import { formatDuration, type SavingsTip } from "@/lib/planner/tips";

/** Cuts from the user's own repeat purchases, and what each does for a goal. */
export function SavingsTips({
  goalName,
  tips,
  hiddenCount = 0,
  onHide,
  onShowHidden,
}: {
  goalName: string | null;
  tips: SavingsTip[];
  /** Tips the user hid, such as something they cannot cut. */
  hiddenCount?: number;
  onHide?: (name: string) => void;
  onShowHidden?: () => void;
}) {
  const showHidden =
    hiddenCount > 0 && onShowHidden ? (
      <button
        className="pressable mt-2 rounded-full px-2 py-1 text-xs font-semibold text-muted-foreground underline underline-offset-2 hover:bg-secondary hover:text-foreground"
        onClick={onShowHidden}
        type="button"
      >
        Show {hiddenCount} hidden {hiddenCount === 1 ? "tip" : "tips"}
      </button>
    ) : null;
  if (!goalName) {
    return (
      <p className="mt-3 text-sm text-muted-foreground">
        Create a goal to see how small cuts bring it closer.
      </p>
    );
  }
  if (!tips.length) {
    return (
      <>
        <p className="mt-3 text-sm text-muted-foreground">
          Nothing you bought more than once in the last 30 days to suggest
          cutting. Tips appear here as you add bills.
        </p>
        {showHidden}
      </>
    );
  }
  return (
    <>
      <ul
        aria-label={`Ways to reach ${goalName} sooner`}
        className="mt-4 space-y-3"
      >
        {tips.map((tip) => (
          <li
            className="flex items-start gap-3 rounded-xl border bg-card p-4 text-sm"
            key={tip.name}
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground">
              <Lightbulb aria-hidden="true" size={16} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                Skip {tip.skip} {tip.name} a {tip.per}
              </p>
              <p className="mt-0.5 text-muted-foreground">
                Saves about {formatRupees(roundRupees(tip.monthlySavingPaise))}{" "}
                a month.{" "}
                <span className="font-medium text-foreground">
                  {tip.daysSooner !== null
                    ? `${goalName} about ${formatDuration(tip.daysSooner)} sooner.`
                    : `That alone funds ${goalName} in ${tip.monthsToFund} months.`}
                </span>
              </p>
            </div>
            {onHide ? (
              <button
                aria-label={`Hide the tip about ${tip.name}`}
                className="pressable -my-1 -mr-2 shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground"
                onClick={() => onHide(tip.name)}
                title="Hide this tip, for something you cannot cut"
                type="button"
              >
                Hide
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {showHidden}
    </>
  );
}

/** Estimates read better in whole rupees. */
function roundRupees(paise: bigint) {
  return ((paise + 50n) / 100n) * 100n;
}
