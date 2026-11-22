"use client";

import { useState, type FormEvent } from "react";
import { getPostAuthPath } from "@/lib/auth-client";
import { AuthFrame } from "./auth-frame";

export function OnboardingForm() {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setPending(true);

    const form = new FormData(event.currentTarget);
    const incomeRupees = String(form.get("income") ?? "");
    if (!/^\d+$/.test(incomeRupees)) {
      setError("Enter monthly income as a whole number of rupees");
      setPending(false);
      return;
    }

    try {
      const response = await fetch("/api/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          monthlyIncomePaise: (BigInt(incomeRupees) * 100n).toString(),
          cycleDay: Number(form.get("cycleDay")),
        }),
      });
      if (!response.ok) {
        const result: unknown = await response.json();
        const message =
          typeof result === "object" &&
          result !== null &&
          "error" in result &&
          typeof result.error === "object" &&
          result.error !== null &&
          "message" in result.error
            ? String(result.error.message)
            : "Could not save your profile";
        setError(message);
        return;
      }
      // A full load: the router may hold the redirect that led here, which
      // would lead straight back.
      window.location.replace(getPostAuthPath("/home"));
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save your profile",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthFrame tagline="Two numbers, and MoneyX can tell you what is safe to spend.">
      <main>
        <form onSubmit={submit} className="w-full">
          <h1 className="text-4xl font-bold">Set up your cycle</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Your cycle starts on payday, so every number lines up with your
            salary.
          </p>
          <label className="mt-8 block text-sm font-medium" htmlFor="income">
            Monthly income (₹)
          </label>
          <input
            id="income"
            name="income"
            type="number"
            inputMode="numeric"
            min="0"
            max="92233720368547758"
            step="1"
            required
            className="mt-2 h-12 w-full rounded-xl border px-4 text-lg tabular-nums"
          />
          <label className="mt-5 block text-sm font-medium" htmlFor="cycleDay">
            Cycle day (1–31)
          </label>
          <input
            id="cycleDay"
            name="cycleDay"
            type="number"
            inputMode="numeric"
            min="1"
            max="31"
            step="1"
            required
            className="mt-2 h-12 w-full rounded-xl border px-4 text-lg tabular-nums"
          />
          {error ? (
            <p
              role="alert"
              className="mt-3 border-l-2 border-destructive pl-3 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={pending}
            className="pressable mt-8 h-13 w-full rounded-full bg-primary font-semibold text-primary-foreground disabled:opacity-60"
          >
            {pending ? "Saving..." : "Continue"}
          </button>
        </form>
      </main>
    </AuthFrame>
  );
}
