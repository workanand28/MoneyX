import { Lightbulb } from "lucide-react";
import { formatRupees } from "@/lib/money";
import { formatDuration, type SavingsTip } from "@/lib/planner/tips";

/** Cuts from the user's own repeat purchases, and what each does for a goal. */
export function SavingsTips({
  goalName,
  tips,
}: {
  goalName: string | null;
  tips: SavingsTip[];
}) {
  if (!goalName) {
    return (
      <p className="mt-3 text-sm text-muted-foreground">
        Create a goal to see how small cuts bring it closer.
      </p>
    );
  }
  if (!tips.length) {
    return (
      <p className="mt-3 text-sm text-muted-foreground">
        Nothing you bought more than once in the last 30 days to suggest
        cutting. Tips appear here as you add bills.
      </p>
    );
  }
  return (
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
          <div className="min-w-0">
            <p className="font-semibold">
              Skip {tip.skip} {tip.name} a {tip.per}
            </p>
            <p className="mt-0.5 text-muted-foreground">
              Saves about {formatRupees(roundRupees(tip.monthlySavingPaise))} a
              month.{" "}
              <span className="font-medium text-foreground">
                {tip.daysSooner !== null
                  ? `${goalName} about ${formatDuration(tip.daysSooner)} sooner.`
                  : `That alone funds ${goalName} in ${tip.monthsToFund} months.`}
              </span>
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Estimates read better in whole rupees. */
function roundRupees(paise: bigint) {
  return ((paise + 50n) / 100n) * 100n;
}
