"use client";

import Image from "next/image";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Camera } from "lucide-react";
import { resizeBillImage, type ResizedBillImage } from "@/lib/bill-image";
import { parseBillLines, type BillDraft } from "@/lib/ocr/parse";
import { prepareForOcr } from "@/lib/ocr/prepare";
import {
  cancelOcr,
  recognizeBillImage,
  type OcrProgress,
} from "@/lib/ocr/worker";
import type { BillReviewCategory } from "@/components/bill-review";
import { BillReview, preloadBillReview } from "@/components/lazy-bill-review";
import { ManualExpense } from "@/components/manual-expense";
import {
  normalizeCategoryKey,
  type CategorizationMemory,
} from "@/lib/categorize";
import type { ExpenseHistoryEntry } from "@/lib/expense-suggestions";

type BillImagePreview = ResizedBillImage & {
  previewUrl: string;
  ocrBlob: Blob | null;
};

type ProcessingPhase = "idle" | "preparing" | "recognizing";

type BillReviewState = {
  draft: BillDraft;
  confidence: number;
  key: number;
};

function getProgressLabel(status: string) {
  switch (status) {
    case "loading tesseract core":
      return "Loading the OCR engine…";
    case "loading language traineddata":
      return "Loading the English model…";
    case "initializing api":
      return "Preparing OCR…";
    case "recognizing text":
      return "Reading your bill…";
    default:
      return "Starting on-device OCR…";
  }
}

const subscribeToNothing = () => () => undefined;

export function BillCapture({
  categories,
  categorizationMemory,
  expenseHistory,
  userId,
}: {
  categories: BillReviewCategory[];
  categorizationMemory: CategorizationMemory;
  expenseHistory: ExpenseHistoryEntry[];
  userId: string;
}) {
  const [activeCategorizationMemory, setActiveCategorizationMemory] =
    useState(categorizationMemory);
  const [image, setImage] = useState<BillImagePreview | null>(null);
  const [phase, setPhase] = useState<ProcessingPhase>("idle");
  const [ocrProgress, setOcrProgress] = useState<OcrProgress | null>(null);
  const [ocrText, setOcrText] = useState<string | null>(null);
  const [review, setReview] = useState<BillReviewState | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState("");
  // A photo picked before hydration would be lost, and re-picking the same file
  // fires no change event, so the input stays disabled until React is ready.
  const hydrated = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
  const previewUrlRef = useRef<string | null>(null);
  const requestIdRef = useRef(0);

  function rememberCategory(
    merchant: string,
    itemName: string,
    categoryId: string | null,
  ) {
    const merchantKey = normalizeCategoryKey(merchant);
    const itemKey = normalizeCategoryKey(itemName);
    setActiveCategorizationMemory((current) => ({
      merchantCategories:
        merchantKey && categoryId
          ? { ...current.merchantCategories, [merchantKey]: categoryId }
          : current.merchantCategories,
      itemCategories: {
        ...current.itemCategories,
        [itemKey]: categoryId,
      },
    }));
  }

  useEffect(
    () => () => {
      requestIdRef.current += 1;
      cancelOcr();
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    },
    [],
  );

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;

    const requestId = ++requestIdRef.current;
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setImage(null);
    setError("");
    setOcrProgress(null);
    setOcrText(null);
    setReview(null);
    setCancelled(false);
    setPhase("preparing");
    // Downloads while the photo is read, so the form is ready when OCR ends.
    preloadBillReview();

    try {
      const resized = await resizeBillImage(file);
      if (requestId !== requestIdRef.current) return;

      const previewUrl = URL.createObjectURL(resized.blob);
      previewUrlRef.current = previewUrl;
      setImage({ ...resized, previewUrl, ocrBlob: null });

      const ocrBlob = await prepareForOcr(resized.blob);
      if (requestId !== requestIdRef.current) return;
      setImage({ ...resized, previewUrl, ocrBlob });
      setPhase("recognizing");
      setOcrProgress({ status: "Starting OCR", progress: 0 });

      const result = await recognizeBillImage(ocrBlob, (progress) => {
        if (requestId === requestIdRef.current) {
          setOcrProgress(progress);
        }
      });
      if (requestId === requestIdRef.current) {
        setOcrText(result.text);
        setReview({
          draft: parseBillLines(result.text.split(/\r?\n/)),
          confidence: result.confidence,
          key: requestId,
        });
      }
    } catch (cause) {
      if (requestId === requestIdRef.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not process the selected image",
        );
      }
    } finally {
      if (requestId === requestIdRef.current) {
        setPhase("idle");
        setOcrProgress(null);
      }
    }
  }

  function handleCancelOcr() {
    requestIdRef.current += 1;
    cancelOcr();
    setPhase("idle");
    setOcrProgress(null);
    setOcrText(null);
    setReview(null);
    setCancelled(true);
    setError("");
  }

  const processing = phase !== "idle";

  return (
    <>
      <section aria-labelledby="capture-heading" className="mt-6">
        <h2 className="sr-only" id="capture-heading">
          Capture a bill
        </h2>

        <label className="pressable flex min-h-14 cursor-pointer items-center justify-center gap-2.5 rounded-full bg-primary px-5 py-3 font-semibold text-primary-foreground shadow-[0_1px_0_rgb(0_0_0/0.04),0_8px_24px_-12px_color-mix(in_srgb,var(--primary)_80%,transparent)] focus-within:ring-3 focus-within:ring-ring/50">
          <Camera aria-hidden="true" size={20} />
          <span>
            {phase === "preparing"
              ? "Preparing image..."
              : phase === "recognizing"
                ? "Reading bill..."
                : "Capture or choose photo"}
          </span>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            disabled={processing || !hydrated}
            onChange={handleFileChange}
            aria-label="Capture or choose a bill photo"
            className="sr-only"
          />
        </label>
        <p className="mt-2.5 text-center text-xs text-muted-foreground">
          Read on this phone. The photo is never uploaded.
        </p>

        {phase === "preparing" ? (
          <p className="mt-4 text-sm text-muted-foreground" role="status">
            Preparing your photo for OCR…
          </p>
        ) : null}
        {phase === "recognizing" ? (
          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground" role="status">
                {getProgressLabel(ocrProgress?.status ?? "")}
              </p>
              <span className="text-xs tabular-nums text-muted-foreground">
                {Math.round((ocrProgress?.progress ?? 0) * 100)}%
              </span>
            </div>
            <progress
              aria-label="OCR progress"
              className="w-full accent-black"
              max={1}
              value={ocrProgress?.progress ?? 0}
            />
            <button
              className="py-1.5 text-sm text-muted-foreground font-medium underline decoration-warm decoration-2 underline-offset-4 hover:decoration-foreground"
              onClick={handleCancelOcr}
              type="button"
            >
              Cancel OCR
            </button>
          </div>
        ) : null}
        {cancelled ? (
          <p className="mt-4 text-sm text-muted-foreground" role="status">
            OCR cancelled. Your photo stays on this device.
          </p>
        ) : null}
        {error ? (
          <p
            className="mt-4 text-sm text-red-600 dark:text-red-400"
            role="alert"
          >
            {error}
          </p>
        ) : null}
        {image ? (
          <div className="mt-5">
            <Image
              src={image.previewUrl}
              alt="Resized bill preview"
              width={image.width}
              height={image.height}
              unoptimized
              className="mx-auto max-h-80 w-auto max-w-full rounded object-contain"
            />
            <p className="mt-2 text-center text-xs text-muted-foreground">
              Resized to {image.width} × {image.height} px ·{" "}
              {Math.round(image.blob.size / 1024)} KB · stored only in this page
            </p>
            {image.ocrBlob ? (
              <p className="mt-1 text-center text-xs text-muted-foreground">
                A separate thresholded image is ready for on-device OCR.
              </p>
            ) : null}
            {ocrText !== null ? (
              <div aria-label="Recognized text" className="mt-4" role="region">
                <h3 className="text-sm font-medium">Recognized text</h3>
                <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded bg-muted p-3 text-sm">
                  {ocrText || "No text could be read from this image."}
                </pre>
              </div>
            ) : null}
            {review ? (
              <BillReview
                key={review.key}
                categories={categories}
                categorizationMemory={activeCategorizationMemory}
                draft={review.draft}
                userId={userId}
                ocrConfidence={review.confidence}
                photo={image.blob}
                onCategoryPreferenceSaved={rememberCategory}
              />
            ) : null}
          </div>
        ) : null}
      </section>
      <ManualExpense
        categories={categories}
        categorizationMemory={activeCategorizationMemory}
        expenseHistory={expenseHistory}
        userId={userId}
      />
    </>
  );
}
