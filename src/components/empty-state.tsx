import type { ReactNode } from "react";

type Kind = "bills" | "groups" | "goals" | "search";

/** Small brand-coloured drawings for lists that have nothing in them yet. */
function Illustration({ kind }: { kind: Kind }) {
  const common = {
    "aria-hidden": true,
    fill: "none",
    height: 96,
    viewBox: "0 0 120 96",
    width: 120,
  } as const;
  const blob = <ellipse cx="60" cy="52" fill="var(--wash)" rx="54" ry="40" />;

  if (kind === "groups") {
    return (
      <svg {...common}>
        {blob}
        <circle cx="44" cy="40" fill="var(--primary)" r="13" />
        <circle cx="76" cy="40" fill="var(--warm)" r="13" />
        <path
          d="M22 78c2-12 11-19 22-19s20 7 22 19M54 78c2-12 11-19 22-19s20 7 22 19"
          stroke="var(--ink)"
          strokeLinecap="round"
          strokeWidth="3"
        />
        <path
          d="M56 22l4-6 4 6"
          stroke="var(--warm)"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="3"
        />
      </svg>
    );
  }
  if (kind === "goals") {
    return (
      <svg {...common}>
        {blob}
        <path
          d="M30 80h60"
          stroke="var(--ink)"
          strokeLinecap="round"
          strokeWidth="3"
        />
        <path
          d="M46 80V22"
          stroke="var(--ink)"
          strokeLinecap="round"
          strokeWidth="3"
        />
        <path d="M47 24h32l-8 10 8 10H47z" fill="var(--primary)" />
        <circle cx="82" cy="70" fill="var(--warm)" r="8" />
        <text
          fill="var(--warm-soft)"
          fontFamily="var(--font-display)"
          fontSize="10"
          fontWeight="700"
          textAnchor="middle"
          x="82"
          y="74"
        >
          ₹
        </text>
      </svg>
    );
  }
  if (kind === "search") {
    return (
      <svg {...common}>
        {blob}
        <circle cx="54" cy="46" r="18" stroke="var(--ink)" strokeWidth="3.5" />
        <path
          d="M67 59l14 14"
          stroke="var(--warm)"
          strokeLinecap="round"
          strokeWidth="5"
        />
      </svg>
    );
  }
  return (
    <svg {...common}>
      {blob}
      <path
        d="M38 16h44v66l-7-5-7 5-7-5-8 5-7-5-8 5z"
        fill="var(--background)"
        stroke="var(--ink)"
        strokeLinejoin="round"
        strokeWidth="3"
      />
      <path
        d="M47 32h26M47 42h18M47 52h22"
        stroke="var(--muted-foreground)"
        strokeLinecap="round"
        strokeWidth="3"
      />
      <circle cx="84" cy="66" fill="var(--primary)" r="11" />
      <path
        d="M84 61v10M79 66h10"
        stroke="var(--primary-foreground)"
        strokeLinecap="round"
        strokeWidth="3"
      />
    </svg>
  );
}

/** An empty list: a drawing and the message, centred. */
export function EmptyState({
  kind,
  children,
}: {
  kind: Kind;
  children: ReactNode;
}) {
  return (
    <div className="enter mt-6 flex flex-col items-center px-6 py-6 text-center">
      <Illustration kind={kind} />
      <p className="mt-3 max-w-xs text-sm text-pretty text-muted-foreground">
        {children}
      </p>
    </div>
  );
}
