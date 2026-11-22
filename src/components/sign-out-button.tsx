"use client";

import { useClerk } from "@clerk/nextjs";
import { useState } from "react";
import { LogOut } from "lucide-react";
import { SIGN_IN_PATH } from "@/lib/auth-paths";
import { clearPrivateData } from "@/lib/private-data";

export function SignOutButton() {
  const { signOut } = useClerk();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function leave() {
    setError("");
    // Clerk ends the session on its server, which needs a connection.
    if (!navigator.onLine) {
      setError("Connect to the internet to sign out.");
      return;
    }
    setPending(true);
    try {
      await clearPrivateData();
      await signOut();
      // A full navigation also discards the router's in-memory pages.
      window.location.assign(SIGN_IN_PATH);
    } catch {
      setError("Could not sign out. Check your connection and try again.");
      setPending(false);
    }
  }

  return (
    <div className="relative flex items-center">
      {error ? (
        <p
          className="absolute right-0 top-full mt-2 w-56 rounded-lg border bg-card p-2 text-xs text-red-700 shadow-md dark:text-red-400"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      <button
        className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground disabled:opacity-60"
        disabled={pending}
        onClick={() => void leave()}
        type="button"
      >
        <LogOut aria-hidden="true" size={16} />
        <span className="sr-only sm:not-sr-only">
          {pending ? "Signing out..." : "Sign out"}
        </span>
      </button>
    </div>
  );
}
