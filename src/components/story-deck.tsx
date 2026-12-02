"use client";

import {
  Children,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/** Instagram-style stories: tap the sides, swipe, or use the arrow keys. */
export function StoryDeck({
  children,
  label,
}: {
  children: ReactNode;
  label: string;
}) {
  const slides = Children.toArray(children);
  const [index, setIndex] = useState(0);
  const touchStart = useRef<number | null>(null);
  const last = slides.length - 1;

  const go = useCallback(
    (next: number) => setIndex(Math.max(0, Math.min(last, next))),
    [last],
  );

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "ArrowRight") go(index + 1);
      if (event.key === "ArrowLeft") go(index - 1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, index]);

  return (
    <section
      aria-label={label}
      aria-roledescription="carousel"
      className="relative mx-auto w-full max-w-md select-none"
      onTouchEnd={(event) => {
        const start = touchStart.current;
        touchStart.current = null;
        if (start === null) return;
        const delta = (event.changedTouches[0]?.clientX ?? start) - start;
        if (Math.abs(delta) > 40) go(index + (delta < 0 ? 1 : -1));
      }}
      onTouchStart={(event) => {
        touchStart.current = event.touches[0]?.clientX ?? null;
      }}
    >
      <div className="mb-3 flex gap-1.5" aria-hidden="true">
        {slides.map((_, i) => (
          <span
            className="h-1 flex-1 overflow-hidden rounded-full bg-border"
            key={i}
          >
            <span
              className={`block h-full rounded-full bg-ink transition-[width] duration-300 ${i <= index ? "w-full" : "w-0"}`}
            />
          </span>
        ))}
      </div>

      <div
        aria-atomic="true"
        aria-live="polite"
        aria-roledescription="slide"
        aria-label={`${index + 1} of ${slides.length}`}
        className="relative"
        key={index}
      >
        <div className="animate-in fade-in slide-in-from-right-2 duration-200">
          {slides[index]}
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3">
        <button
          aria-label="Previous"
          className="inline-flex size-11 items-center justify-center rounded-full hover:bg-secondary disabled:opacity-40"
          disabled={index === 0}
          onClick={() => go(index - 1)}
          type="button"
        >
          <ChevronLeft aria-hidden="true" size={20} />
        </button>
        <p className="text-sm text-muted-foreground tabular-nums">
          {index + 1} / {slides.length}
        </p>
        <button
          aria-label="Next"
          className="inline-flex size-11 items-center justify-center rounded-full hover:bg-secondary disabled:opacity-40"
          disabled={index === last}
          onClick={() => go(index + 1)}
          type="button"
        >
          <ChevronRight aria-hidden="true" size={20} />
        </button>
      </div>
    </section>
  );
}
