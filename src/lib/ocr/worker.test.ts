import { beforeEach, describe, expect, it, vi } from "vitest";

const { createWorkerMock } = vi.hoisted(() => ({
  createWorkerMock: vi.fn(),
}));

vi.mock("tesseract.js", () => ({
  createWorker: createWorkerMock,
}));

type MockWorker = {
  recognize: ReturnType<typeof vi.fn>;
  terminate: ReturnType<typeof vi.fn>;
};

type WorkerOptions = {
  corePath: string;
  langPath: string;
  workerPath: string;
  logger: (message: { status: string; progress: number }) => void;
};

function getWorkerOptions(): WorkerOptions {
  const options = createWorkerMock.mock.calls[0]?.[2] as
    WorkerOptions | undefined;
  if (!options) throw new Error("The OCR worker options were not provided");
  return options;
}

describe("OCR worker", () => {
  beforeEach(() => {
    vi.resetModules();
    createWorkerMock.mockReset();
  });

  it("creates one local English worker and reuses it", async () => {
    const worker: MockWorker = {
      recognize: vi
        .fn()
        .mockResolvedValue({ data: { text: "Total ₹50.00", confidence: 83 } }),
      terminate: vi.fn().mockResolvedValue(undefined),
    };
    const progress = vi.fn();
    let resolveWorker: (worker: MockWorker) => void = () => undefined;
    createWorkerMock.mockImplementation(
      () =>
        new Promise<MockWorker>((resolve) => {
          resolveWorker = resolve;
        }),
    );

    const { recognizeBillImage } = await import("./worker");
    const firstRecognition = recognizeBillImage(new Blob(["image"]), progress);

    await vi.waitFor(() => expect(createWorkerMock).toHaveBeenCalledOnce());
    const options = getWorkerOptions();
    options.logger({ status: "loading language traineddata", progress: 0.4 });
    resolveWorker(worker);

    await expect(firstRecognition).resolves.toEqual({
      text: "Total ₹50.00",
      confidence: 83,
    });
    await expect(
      recognizeBillImage(new Blob(["another image"]), vi.fn()),
    ).resolves.toEqual({ text: "Total ₹50.00", confidence: 83 });

    expect(progress).toHaveBeenCalledWith({
      status: "loading language traineddata",
      progress: 0.4,
    });
    expect(createWorkerMock).toHaveBeenCalledOnce();
    expect(worker.recognize).toHaveBeenCalledTimes(2);
    expect(createWorkerMock.mock.calls[0]?.[0]).toBe("eng");
    expect(options).toMatchObject({
      corePath: "/tesseract/core",
      langPath: "/tesseract/lang",
      workerPath: "/tesseract/worker.min.js",
    });
  });

  it("terminates the worker and rejects a cancelled recognition", async () => {
    const worker: MockWorker = {
      recognize: vi.fn(),
      terminate: vi.fn().mockResolvedValue(undefined),
    };
    let finishRecognition: (result: {
      data: { text: string; confidence: number };
    }) => void = () => undefined;
    worker.recognize.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishRecognition = resolve;
        }),
    );
    createWorkerMock.mockResolvedValue(worker);

    const { cancelOcr, recognizeBillImage } = await import("./worker");
    const recognition = recognizeBillImage(new Blob(["image"]), vi.fn());
    await vi.waitFor(() => expect(worker.recognize).toHaveBeenCalledOnce());

    cancelOcr();
    finishRecognition({ data: { text: "late result", confidence: 90 } });

    await expect(recognition).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(worker.terminate).toHaveBeenCalledOnce());
  });
});
