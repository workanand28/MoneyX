/** A small price line; the last point is marked. Decorative: the text says it. */
export function Sparkline({
  values,
  rising,
}: {
  values: readonly number[];
  rising: boolean;
}) {
  if (values.length < 2) return null;
  const width = 72;
  const height = 24;
  const pad = 3;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const points = values.map((value, i) => [
    pad + (i * (width - pad * 2)) / (values.length - 1),
    height - pad - ((value - min) * (height - pad * 2)) / span,
  ]);
  const [lastX, lastY] = points.at(-1)!;
  const colour = rising ? "var(--destructive)" : "var(--ink)";
  return (
    <svg
      aria-hidden="true"
      className="shrink-0 overflow-visible"
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
    >
      <polyline
        fill="none"
        points={points.map(([x, y]) => `${x},${y}`).join(" ")}
        stroke={colour}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeOpacity={0.85}
        strokeWidth={1.75}
      />
      <circle cx={lastX} cy={lastY} fill={colour} r={2.75} />
    </svg>
  );
}
