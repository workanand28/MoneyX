import { BrandMark } from "@/components/brand-mark";

export default function OfflinePage() {
  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden p-6 text-center">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_50%_at_50%_30%,color-mix(in_srgb,var(--primary)_22%,transparent),transparent_70%)]"
      />
      <section className="relative flex flex-col items-center">
        <svg
          aria-hidden="true"
          fill="none"
          height="88"
          viewBox="0 0 120 88"
          width="120"
        >
          <path
            d="M34 70h52a18 18 0 0 0 2-35.9A26 26 0 0 0 38.3 30 20 20 0 0 0 34 70z"
            fill="var(--wash)"
            stroke="var(--ink)"
            strokeLinejoin="round"
            strokeWidth="3"
          />
          <path
            d="M50 50l20-20M70 50L50 30"
            stroke="var(--warm)"
            strokeLinecap="round"
            strokeWidth="4"
          />
        </svg>
        <h1 className="enter mt-4 text-3xl font-bold sm:text-4xl">
          You are offline
        </h1>
        <p className="mt-3 max-w-xs text-muted-foreground">
          Reconnect to continue using MoneyX.
        </p>
        <span className="mt-8 flex items-center gap-2 font-heading text-sm font-semibold text-muted-foreground">
          <BrandMark size={18} />
          MoneyX
        </span>
      </section>
    </main>
  );
}
