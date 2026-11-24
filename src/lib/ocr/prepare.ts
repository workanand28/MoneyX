import { decodeImage } from "../image";

export type RgbaPixels = {
  data: Uint8ClampedArray;
  width: number;
  height: number;
};

function findOtsuThreshold(histogram: Uint32Array, pixelCount: number): number {
  let totalIntensity = 0;
  let firstOccupiedLevel = -1;
  let lastOccupiedLevel = -1;

  for (let level = 0; level < histogram.length; level += 1) {
    const count = histogram[level] ?? 0;
    totalIntensity += level * count;
    if (count > 0) {
      if (firstOccupiedLevel === -1) firstOccupiedLevel = level;
      lastOccupiedLevel = level;
    }
  }

  if (firstOccupiedLevel === lastOccupiedLevel) {
    return firstOccupiedLevel >= 128
      ? firstOccupiedLevel - 1
      : firstOccupiedLevel;
  }

  let backgroundCount = 0;
  let backgroundIntensity = 0;
  let bestVariance = -1;
  let threshold = firstOccupiedLevel;

  for (let level = 0; level < histogram.length; level += 1) {
    const count = histogram[level] ?? 0;
    backgroundCount += count;
    backgroundIntensity += level * count;

    const foregroundCount = pixelCount - backgroundCount;
    if (backgroundCount === 0 || foregroundCount === 0) continue;

    const backgroundMean = backgroundIntensity / backgroundCount;
    const foregroundMean =
      (totalIntensity - backgroundIntensity) / foregroundCount;
    const difference = backgroundMean - foregroundMean;
    const variance =
      (backgroundCount / pixelCount) *
      (foregroundCount / pixelCount) *
      difference *
      difference;

    if (variance > bestVariance) {
      bestVariance = variance;
      threshold = level;
    }
  }

  return threshold;
}

export function prepareImageData({ data, width, height }: RgbaPixels): number {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    data.length !== width * height * 4
  ) {
    throw new Error("Invalid image data dimensions");
  }

  let minimum = 255;
  let maximum = 0;
  for (let index = 0; index < data.length; index += 4) {
    const gray = Math.round(
      data[index]! * 0.299 +
        data[index + 1]! * 0.587 +
        data[index + 2]! * 0.114,
    );
    data[index] = gray;
    minimum = Math.min(minimum, gray);
    maximum = Math.max(maximum, gray);
  }

  const histogram = new Uint32Array(256);
  const contrastRange = maximum - minimum;
  for (let index = 0; index < data.length; index += 4) {
    const stretched =
      contrastRange === 0
        ? data[index]!
        : Math.round(((data[index]! - minimum) * 255) / contrastRange);
    data[index] = stretched;
    histogram[stretched] = (histogram[stretched] ?? 0) + 1;
  }

  const threshold = findOtsuThreshold(histogram, width * height);
  for (let index = 0; index < data.length; index += 4) {
    const binary = data[index]! > threshold ? 255 : 0;
    data[index] = binary;
    data[index + 1] = binary;
    data[index + 2] = binary;
    data[index + 3] = 255;
  }

  return threshold;
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("Could not encode the OCR image"));
      }
    }, "image/png");
  });
}

export async function prepareForOcr(image: Blob): Promise<Blob> {
  const decoded = await decodeImage(image);
  let canvas: HTMLCanvasElement | null = null;

  try {
    canvas = document.createElement("canvas");
    canvas.width = decoded.width;
    canvas.height = decoded.height;

    const context = canvas.getContext("2d", {
      alpha: false,
      willReadFrequently: true,
    });
    if (!context) {
      throw new Error("This browser cannot prepare the image for OCR");
    }

    context.drawImage(decoded.source, 0, 0);
    const imageData = context.getImageData(0, 0, decoded.width, decoded.height);
    prepareImageData(imageData);
    context.putImageData(imageData, 0, 0);
    return await canvasToPng(canvas);
  } finally {
    decoded.dispose();
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}
