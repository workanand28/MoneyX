/**
 * The MoneyX mark: a forest wallet with an orange card on a lime tile, the
 * same art as the app icon.
 */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      className="shrink-0"
      height={size}
      viewBox="0 0 512 512"
      width={size}
    >
      <rect fill="#9fe870" height="512" rx="128" width="512" />
      <rect
        fill="#e0802f"
        height="110"
        rx="18"
        transform="rotate(-10 260 187)"
        width="180"
        x="170"
        y="132"
      />
      <rect fill="#163300" height="190" rx="40" width="256" x="128" y="182" />
      <rect fill="#3f7d14" height="64" rx="32" width="84" x="300" y="245" />
      <circle cx="342" cy="277" fill="#9fe870" r="12" />
    </svg>
  );
}
