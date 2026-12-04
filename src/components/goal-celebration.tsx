import { PartyPopper, X } from "lucide-react";

const PIECES = Array.from({ length: 18 }, (_, index) => index);
const COLOURS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--primary)",
  "var(--chart-4)",
  "var(--warm)",
];

/** Shown on a goal's card the moment the savings logged reach its target. */
export function GoalCelebration({
  name,
  onClose,
}: {
  name: string;
  onClose: () => void;
}) {
  return (
    <div className="relative mb-4 overflow-hidden rounded-xl bg-accent p-4 text-accent-foreground">
      <div aria-hidden="true" className="confetti">
        {PIECES.map((piece) => (
          <span
            key={piece}
            style={{
              left: `${(piece * 37) % 100}%`,
              background: COLOURS[piece % COLOURS.length],
              animationDelay: `${(piece % 6) * 90}ms`,
            }}
          />
        ))}
      </div>
      <div className="relative flex items-start gap-3">
        <PartyPopper aria-hidden="true" className="mt-0.5 shrink-0" size={22} />
        <div className="min-w-0 flex-1">
          <p className="font-heading text-lg font-semibold">
            You reached your {name} goal!
          </p>
          <p className="mt-0.5 text-sm">
            Every bit you logged added up. Time to enjoy it, or set the next
            goal.
          </p>
        </div>
        <button
          aria-label="Close"
          className="pressable -m-1 rounded-full p-1.5 hover:bg-background/60"
          onClick={onClose}
          type="button"
        >
          <X aria-hidden="true" size={16} />
        </button>
      </div>
    </div>
  );
}
