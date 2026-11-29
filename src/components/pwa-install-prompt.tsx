"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Share } from "lucide-react";

type InstallChoice = {
  outcome: "accepted" | "dismissed";
  platform: string;
};

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<InstallChoice>;
}

function getInstallStatus() {
  const userAgent = navigator.userAgent;
  const isIOS =
    /iPad|iPhone|iPod/i.test(userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isSafari =
    /Safari/i.test(userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(userAgent);
  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    ("standalone" in navigator &&
      (navigator as Navigator & { standalone?: boolean }).standalone === true);

  return `${isStandalone ? "1" : "0"}:${isIOS && isSafari ? "1" : "0"}`;
}

function subscribeToInstallStatus(onChange: () => void) {
  const displayMode = window.matchMedia("(display-mode: standalone)");
  window.addEventListener("appinstalled", onChange);
  displayMode.addEventListener("change", onChange);
  onChange();

  return () => {
    window.removeEventListener("appinstalled", onChange);
    displayMode.removeEventListener("change", onChange);
  };
}

export function PwaInstallPrompt() {
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(
    null,
  );
  const installStatus = useSyncExternalStore(
    subscribeToInstallStatus,
    getInstallStatus,
    () => "0:0",
  );
  const [installationAccepted, setInstallationAccepted] = useState(false);
  const isInstalled = installationAccepted || installStatus.startsWith("1:");
  const isIOSSafari = installStatus.endsWith(":1");
  const [error, setError] = useState("");

  useEffect(() => {
    function handleBeforeInstallPrompt(event: Event) {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
    }

    function handleAppInstalled() {
      setInstallationAccepted(true);
      setInstallEvent(null);
    }

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt,
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  async function install() {
    if (!installEvent) return;

    setError("");
    try {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      if (choice.outcome === "accepted") {
        setInstallationAccepted(true);
      }
      setInstallEvent(null);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not open the install prompt",
      );
    }
  }

  if (isInstalled || (!installEvent && !isIOSSafari)) return null;

  return (
    <aside className="mt-8 max-w-sm border-t pt-4 text-left">
      {installEvent ? (
        <button
          type="button"
          onClick={install}
          className="h-11 w-full rounded-lg bg-primary px-4 font-medium text-primary-foreground"
        >
          Install MoneyX
        </button>
      ) : null}
      {isIOSSafari ? (
        <div className={installEvent ? "mt-4 border-t pt-4" : ""}>
          <p className="font-medium">Add MoneyX to your Home Screen</p>
          <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
            Tap Share <Share aria-label="Share" size={16} /> in Safari, then
            choose “Add to Home Screen”.
          </p>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
    </aside>
  );
}
