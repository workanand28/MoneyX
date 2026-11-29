"use client";

import { useState } from "react";
import { summaryPdfFileName } from "@/lib/summary-query";

async function loadPdf(cycleKey: string) {
  let response: Response;
  try {
    response = await fetch(`/api/summary/pdf?cycle=${cycleKey}`);
  } catch {
    throw new Error("Connect to the internet to create the PDF.");
  }
  if (!response.ok) {
    throw new Error(`Could not create the PDF (HTTP ${response.status}).`);
  }
  return new File([await response.blob()], summaryPdfFileName(cycleKey), {
    type: "application/pdf",
  });
}

function saveFile(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  // Safari reads the URL after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function SummaryActions({
  cycleKey,
  shareText,
}: {
  cycleKey: string;
  shareText: string;
}) {
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  async function run(action: (file: File) => Promise<string>) {
    setPending(true);
    setMessage("");
    try {
      setMessage(await action(await loadPdf(cycleKey)));
    } catch (cause) {
      setMessage(
        cause instanceof Error ? cause.message : "Could not create the PDF.",
      );
    } finally {
      setPending(false);
    }
  }

  async function download(file: File) {
    saveFile(file);
    return "PDF downloaded.";
  }

  async function share(file: File) {
    const title = "MoneyX month-end summary";
    const data = navigator.canShare?.({ files: [file] })
      ? { files: [file], title }
      : { title, text: shareText };
    if (!navigator.share) {
      saveFile(file);
      return "PDF downloaded; this browser does not support sharing.";
    }
    try {
      await navigator.share(data);
      return "";
    } catch (cause) {
      const name = cause instanceof DOMException ? cause.name : "";
      if (name === "AbortError") return "";
      // A slow PDF can outlive the tap that browsers require for sharing.
      saveFile(file);
      return "PDF downloaded; sharing was not available.";
    }
  }

  return (
    <div className="flex flex-wrap gap-x-5 gap-y-2">
      <button
        className="py-2 text-sm font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground disabled:opacity-60"
        disabled={pending}
        onClick={() => void run(download)}
        type="button"
      >
        Download PDF
      </button>
      <button
        className="py-2 text-sm font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground disabled:opacity-60"
        disabled={pending}
        onClick={() => void run(share)}
        type="button"
      >
        Share summary
      </button>
      <p className="basis-full text-sm text-muted-foreground" role="status">
        {pending ? "Creating the PDF…" : message}
      </p>
    </div>
  );
}
