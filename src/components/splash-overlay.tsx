"use client";

import { useEffect, useState } from "react";
import { SPLASH_SEEN_KEY } from "@/lib/splash";
import { SplashMark } from "./app-splash";

/** How long the mark stays once the app is ready, then how long it fades. */
const HOLD_MS = 600;
const FADE_MS = 300;

/**
 * Keeps the opening splash on screen for a moment after the app has loaded,
 * then fades it out: once per tab session, so on opening the app and on
 * signing in, but not on every reload or between tabs of the app.
 */
export function SplashOverlay() {
  const [phase, setPhase] = useState<"shown" | "leaving" | "gone">("shown");

  useEffect(() => {
    let seen = false;
    try {
      seen = sessionStorage.getItem(SPLASH_SEEN_KEY) !== null;
      sessionStorage.setItem(SPLASH_SEEN_KEY, "1");
    } catch {
      // Without storage it plays every time, which is harmless.
    }
    const hold = seen ? 0 : HOLD_MS;
    const leave = window.setTimeout(() => setPhase("leaving"), hold);
    const end = window.setTimeout(
      () => setPhase("gone"),
      seen ? 0 : hold + FADE_MS,
    );
    return () => {
      window.clearTimeout(leave);
      window.clearTimeout(end);
    };
  }, []);

  if (phase === "gone") return null;
  return (
    <div
      aria-hidden="true"
      className={`app-splash fixed inset-0 z-[100] flex items-center justify-center bg-background transition-opacity duration-300 ${
        phase === "leaving" ? "pointer-events-none opacity-0" : ""
      }`}
    >
      <SplashMark />
    </div>
  );
}
