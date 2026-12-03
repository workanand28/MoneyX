import Link from "next/link";
import type { ReactNode } from "react";
import { BrandMark } from "./brand-mark";

/**
 * The branded page around sign-in, sign-up and onboarding: the mark, a line
 * about the app and a soft wash, with the form itself in the middle.
 */
export function AuthFrame({
  children,
  tagline = "Spend clearly. Split fairly. Save on purpose.",
}: {
  children: ReactNode;
  tagline?: string;
}) {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-background">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[55vh] bg-[radial-gradient(90%_70%_at_10%_0%,color-mix(in_srgb,var(--primary)_32%,transparent),transparent_65%),radial-gradient(70%_60%_at_100%_10%,color-mix(in_srgb,var(--warm)_20%,transparent),transparent_60%)]"
      />
      <header className="relative mx-auto flex w-full max-w-md items-center gap-2 px-6 pt-[max(1.25rem,env(safe-area-inset-top))]">
        <Link
          className="flex items-center gap-2 rounded-lg font-heading text-lg font-semibold tracking-tight"
          href="/"
        >
          <BrandMark />
          MoneyX
        </Link>
      </header>
      <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-8">
        <p className="enter mx-auto mb-8 max-w-xs text-center font-heading text-2xl leading-tight font-semibold text-balance text-muted-foreground">
          {tagline}
        </p>
        <div className="enter enter-1">{children}</div>
      </div>
    </div>
  );
}

/** Shown while the sign-in or sign-up form loads. */
export function AuthLoading({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center gap-4 py-16">
      <span className="brand-pulse">
        <BrandMark size={44} />
      </span>
      <p className="text-sm text-muted-foreground" role="status">
        {label}
      </p>
    </div>
  );
}
