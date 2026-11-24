import type { LoggerMessage, Worker } from "tesseract.js";

export type OcrProgress = {
  status: string;
  progress: number;
};

export type BillOcrResult = {
  text: string;
  confidence: number;
};

type ActiveOcr = {
  cancelled: boolean;
  onProgress: (progress: OcrProgress) => void;
};

let workerPromise: Promise<Worker> | null = null;
let activeOcr: ActiveOcr | null = null;
let progressTarget: ActiveOcr | null = null;
let cleanupPromise: Promise<void> = Promise.resolve();
let cleanupError: unknown;

function reportProgress(message: LoggerMessage) {
  if (!progressTarget || progressTarget.cancelled) return;

  progressTarget.onProgress({
    status: message.status,
    progress: Number.isFinite(message.progress)
      ? Math.min(1, Math.max(0, message.progress))
      : 0,
  });
}

async function getWorker(task: ActiveOcr): Promise<Worker> {
  await cleanupPromise;
  if (cleanupError) throw cleanupError;
  if (task.cancelled) throw createAbortError();

  progressTarget = task;
  if (!workerPromise) {
    const pendingWorker = import("tesseract.js").then(({ createWorker }) =>
      createWorker("eng", 1, {
        corePath: "/tesseract/core",
        langPath: "/tesseract/lang",
        workerPath: "/tesseract/worker.min.js",
        gzip: true,
        logger: reportProgress,
      }),
    );
    workerPromise = pendingWorker;
    void pendingWorker.catch(() => {
      if (workerPromise === pendingWorker) workerPromise = null;
    });
  }

  const pendingWorker = workerPromise;
  if (!pendingWorker) throw new Error("Could not initialize the OCR worker");
  return pendingWorker;
}

function createAbortError() {
  const error = new Error("OCR was cancelled");
  error.name = "AbortError";
  return error;
}

export async function recognizeBillImage(
  image: Blob,
  onProgress: (progress: OcrProgress) => void,
): Promise<BillOcrResult> {
  if (activeOcr) {
    throw new Error("An OCR operation is already in progress");
  }

  const task: ActiveOcr = { cancelled: false, onProgress };
  activeOcr = task;

  try {
    const worker = await getWorker(task);
    if (task.cancelled) throw createAbortError();

    const result = await worker.recognize(image);
    if (task.cancelled) throw createAbortError();
    return {
      text: result.data.text,
      confidence: result.data.confidence,
    };
  } catch (error) {
    if (task.cancelled) throw createAbortError();
    throw error;
  } finally {
    if (activeOcr === task) activeOcr = null;
    if (progressTarget === task) progressTarget = null;
  }
}

export function cancelOcr() {
  const task = activeOcr;
  if (!task) return;

  task.cancelled = true;
  activeOcr = null;
  if (progressTarget === task) progressTarget = null;

  const pendingWorker = workerPromise;
  if (!pendingWorker) return;

  workerPromise = null;
  const terminateWorker = pendingWorker.then(
    (worker) => worker.terminate().then(() => undefined),
    () => undefined,
  );
  cleanupPromise = Promise.all([cleanupPromise, terminateWorker]).then(
    () => undefined,
    (error: unknown) => {
      cleanupError = error;
    },
  );
}
