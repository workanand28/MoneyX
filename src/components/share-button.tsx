"use client";

import { useState } from "react";
import { Check, Share2 } from "lucide-react";

/** The phone's share sheet where there is one, otherwise the clipboard. */
export function ShareButton({ text, title }: { text: string; title: string }) {
  const [status, setStatus] = useState("");

  async function share() {
    setStatus("");
    try {
      if (navigator.share) {
        await navigator.share({ title, text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setStatus("Copied. Paste it anywhere.");
    } catch (cause) {
      // Closing the share sheet is not an error.
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setStatus("Could not share. Try again.");
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <button
        className="inline-flex h-12 items-center gap-2 rounded-full bg-[#9fe870] px-6 font-semibold text-[#163300] hover:bg-[#b3f08f]"
        onClick={() => void share()}
        type="button"
      >
        {status.startsWith("Copied") ? (
          <Check aria-hidden="true" size={18} />
        ) : (
          <Share2 aria-hidden="true" size={18} />
        )}
        Share my Wrapped
      </button>
      <p className="min-h-5 text-sm text-[var(--muted-text)]" role="status">
        {status}
      </p>
    </div>
  );
}
