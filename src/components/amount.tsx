import { formatRupees } from "@/lib/money";

/**
 * A rupee amount for display: the rupee sign and paise set smaller and
 * quieter than the rupees, as on a premium statement. Its text is exactly the
 * formatted amount, so it reads and matches the same as plain text.
 */
export function Amount({
  paise,
  className = "",
  showPaise = true,
}: {
  paise: bigint;
  className?: string;
  /** False rounds to whole rupees, for estimates and hero figures. */
  showPaise?: boolean;
}) {
  const shown = showPaise
    ? paise
    : ((paise + (paise < 0n ? -50n : 50n)) / 100n) * 100n;
  const text = formatRupees(shown);
  const match = /^(-?)₹([\d,]+)(\.\d+)?$/.exec(text);
  if (!match) return <span className={className}>{text}</span>;
  const [, sign, rupees, fraction] = match;
  return (
    <span className={`whitespace-nowrap tabular-nums ${className}`}>
      {sign}
      <span className="mr-[0.04em] align-[0.08em] text-[0.62em] font-medium opacity-70">
        ₹
      </span>
      {rupees}
      {fraction ? (
        <span className="text-[0.55em] font-medium opacity-60">{fraction}</span>
      ) : null}
    </span>
  );
}
