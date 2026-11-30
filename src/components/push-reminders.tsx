"use client";

import { useEffect, useState } from "react";
import {
  isPushSupported,
  isSubscribedToPush,
  subscribeToPush,
  unsubscribeFromPush,
} from "@/lib/push-client";

type Status = "checking" | "unsupported" | "on" | "off";

export function PushReminders() {
  const [status, setStatus] = useState<Status>("checking");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let active = true;
    const check = async (): Promise<Status> => {
      if (!isPushSupported()) return "unsupported";
      return (await isSubscribedToPush()) ? "on" : "off";
    };
    check()
      .catch((): Status => "off")
      .then((next) => {
        if (active) setStatus(next);
      });
    return () => {
      active = false;
    };
  }, []);

  async function toggle() {
    setPending(true);
    setMessage("");
    try {
      if (status === "on") {
        await unsubscribeFromPush();
        setStatus("off");
        setMessage("Reminders turned off.");
      } else {
        await subscribeToPush();
        setStatus("on");
        setMessage("Daily reminders turned on.");
      }
    } catch (cause) {
      setMessage(
        cause instanceof Error ? cause.message : "Could not update reminders.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="enter border-t border-border/70 pt-8">
      <h2 className="font-semibold">Phone reminders</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Get cycle-end, goal contribution, and group debt reminders.
      </p>
      {status === "unsupported" ? (
        <p className="mt-3 text-sm text-muted-foreground">
          This browser cannot receive reminders. On iPhone, add MoneyX to your
          Home Screen first.
        </p>
      ) : (
        <button
          className="mt-3 py-2 text-sm font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground disabled:opacity-60"
          disabled={pending || status === "checking"}
          onClick={() => void toggle()}
          type="button"
        >
          {pending
            ? "Updating…"
            : status === "on"
              ? "Turn off reminders"
              : "Turn on reminders"}
        </button>
      )}
      {message ? (
        <p className="mt-2 text-sm text-muted-foreground" role="status">
          {message}
        </p>
      ) : null}
    </section>
  );
}
