import { decodeImage } from "./image";

export const MAX_BILL_IMAGE_EDGE = 1600;
const JPEG_QUALITY = 0.84;

export type ImageDimensions = {
  width: number;
  height: number;
};

export type ResizedBillImage = ImageDimensions & {
  blob: Blob;
};

export function getResizedDimensions(
  width: number,
  height: number,
  maxEdge = MAX_BILL_IMAGE_EDGE,
): ImageDimensions {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0 ||
    !Number.isSafeInteger(maxEdge) ||
    maxEdge <= 0
  ) {
    throw new Error("Image dimensions and maximum edge must be positive");
  }

  const longestEdge = Math.max(width, height);
  if (longestEdge <= maxEdge) {
    return {
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)),
    };
  }

  const scale = maxEdge / longestEdge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("Could not resize this image"));
        }
      },
      "image/jpeg",
      JPEG_QUALITY,
    );
  });
}

export async function resizeBillImage(file: File): Promise<ResizedBillImage> {
  if (file.type && !file.type.startsWith("image/")) {
    throw new Error("Choose an image file");
  }

  const decoded = await decodeImage(file);
  let canvas: HTMLCanvasElement | null = null;

  try {
    const dimensions = getResizedDimensions(decoded.width, decoded.height);
    canvas = document.createElement("canvas");
    canvas.width = dimensions.width;
    canvas.height = dimensions.height;

    const context = canvas.getContext("2d", { alpha: false });
    if (!context) {
      throw new Error("This browser cannot process the selected image");
    }

    context.fillStyle = "#fff";
    context.fillRect(0, 0, dimensions.width, dimensions.height);
    context.drawImage(
      decoded.source,
      0,
      0,
      dimensions.width,
      dimensions.height,
    );

    return { ...dimensions, blob: await canvasToJpeg(canvas) };
  } finally {
    decoded.dispose();
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}
