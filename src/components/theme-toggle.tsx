"use client";

import { useLayoutEffect } from "react";
import { Moon, Sun } from "lucide-react";

export function ThemeToggle() {
  // Re-applies the theme after React clears the class on the dev Strict Mode
  // remount. A no-op in production.
  useLayoutEffect(() => {
    let dark = false;
    try {
      const saved = localStorage.getItem("theme");
      dark = saved
        ? saved === "dark"
        : window.matchMedia("(prefers-color-scheme: dark)").matches;
    } catch {
      dark = false;
    }
    document.documentElement.classList.toggle("dark", dark);
  }, []);

  function toggleTheme() {
    const dark = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", dark);
    try {
      localStorage.setItem("theme", dark ? "dark" : "light");
    } catch {
      // Persistence is best-effort; the class is already applied.
    }
  }

  return (
    <button
      aria-label="Toggle theme"
      className="inline-flex size-9 items-center justify-center rounded-lg text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      onClick={toggleTheme}
      type="button"
    >
      <Sun aria-hidden="true" className="hidden dark:block" size={16} />
      <Moon aria-hidden="true" className="dark:hidden" size={16} />
    </button>
  );
}
