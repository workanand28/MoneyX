/** The MoneyX mark: a lime tile with a forest X. */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      className="shrink-0"
      height={size}
      viewBox="0 0 32 32"
      width={size}
    >
      <rect fill="#9fe870" height="32" rx="8" width="32" />
      <path
        d="M10.5 10.5l11 11M21.5 10.5l-11 11"
        stroke="#163300"
        strokeLinecap="round"
        strokeWidth="3.4"
      />
    </svg>
  );
}
