import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createWorker } from "tesseract.js";
import { describe, expect, it } from "vitest";
import { parseBillLines } from "./parse";

const receiptFixtures = [
  { file: "restaurant.png", totalPaise: 37800n },
  { file: "kirana.png", totalPaise: 33800n },
  { file: "pharmacy.png", totalPaise: 4000n },
  { file: "fuel.png", totalPaise: 100000n },
  { file: "food-delivery.png", totalPaise: 27000n },
];

describe("real Tesseract OCR integration", () => {
  it("extracts the correct total from at least four receipt images", async () => {
    const worker = await createWorker("eng", 1, {
      langPath: resolve(process.cwd(), "public", "tesseract", "lang"),
      gzip: true,
      cacheMethod: "none",
    });

    const results: {
      file: string;
      expected: bigint;
      actual: bigint | null;
    }[] = [];

    try {
      for (const fixture of receiptFixtures) {
        const imagePath = fileURLToPath(
          new URL(`./fixtures/${fixture.file}`, import.meta.url),
        );
        const { data } = await worker.recognize(imagePath);
        const draft = parseBillLines(data.text.split(/\r?\n/));
        results.push({
          file: fixture.file,
          expected: fixture.totalPaise,
          actual: draft.totalPaise,
        });
      }
    } finally {
      await worker.terminate();
    }

    const correctCount = results.filter(
      ({ actual, expected }) => actual === expected,
    ).length;
    expect(
      correctCount,
      results
        .map(({ file, actual, expected }) => `${file}: ${actual}/${expected}`)
        .join(", "),
    ).toBeGreaterThanOrEqual(4);
  }, 180_000);
});
