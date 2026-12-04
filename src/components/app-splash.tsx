import { BrandMark } from "./brand-mark";

/** The MoneyX mark and name, centred: what opening the app looks like. */
export function SplashMark() {
  return (
    <div className="flex flex-col items-center gap-4">
      <span className="brand-pulse">
        <BrandMark size={72} />
      </span>
      <span className="font-heading text-2xl font-semibold tracking-tight">
        MoneyX
      </span>
    </div>
  );
}

/** Fills the screen while the signed-in app checks the session and loads. */
export function SplashScreen() {
  return (
    <div className="flex min-h-dvh flex-1 flex-col items-center justify-center bg-background">
      <p className="sr-only" role="status">
        Opening MoneyX…
      </p>
      <SplashMark />
    </div>
  );
}
