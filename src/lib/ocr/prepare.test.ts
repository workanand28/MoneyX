import { describe, expect, it } from "vitest";
import { prepareImageData } from "./prepare";

function createRgbaPixels(values: number[]) {
  const data = new Uint8ClampedArray(values.length * 4);
  values.forEach((value, index) => {
    const offset = index * 4;
    data[offset] = value;
    data[offset + 1] = value;
    data[offset + 2] = value;
    data[offset + 3] = 255;
  });
  return data;
}

describe("OCR image preparation", () => {
  it("contrast-stretches grayscale pixels and applies Otsu thresholding", () => {
    const data = createRgbaPixels([40, 50, 60, 190, 210, 220]);

    const threshold = prepareImageData({
      data,
      width: 3,
      height: 2,
    });

    expect(threshold).toBeGreaterThanOrEqual(0);
    expect(threshold).toBeLessThan(255);
    expect(Array.from({ length: 6 }, (_, index) => data[index * 4])).toEqual([
      0, 0, 0, 255, 255, 255,
    ]);
    for (let index = 0; index < data.length; index += 4) {
      expect(data[index + 1]).toBe(data[index]);
      expect(data[index + 2]).toBe(data[index]);
      expect(data[index + 3]).toBe(255);
    }
  });

  it("converts colored pixels to grayscale before thresholding", () => {
    const data = new Uint8ClampedArray([
      255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255,
    ]);

    prepareImageData({ data, width: 3, height: 1 });

    expect(data[0]).toBe(data[1]);
    expect(data[1]).toBe(data[2]);
    expect(data[4]).toBe(data[5]);
    expect(data[5]).toBe(data[6]);
    expect(data[8]).toBe(data[9]);
    expect(data[9]).toBe(data[10]);
    expect(new Set([data[0], data[4], data[8]]).size).toBeGreaterThan(1);
  });

  it("handles uniform black and white images without inverting them", () => {
    const black = createRgbaPixels([0, 0]);
    const white = createRgbaPixels([255, 255]);

    prepareImageData({ data: black, width: 2, height: 1 });
    prepareImageData({ data: white, width: 2, height: 1 });

    expect(black[0]).toBe(0);
    expect(white[0]).toBe(255);
  });

  it("rejects inconsistent pixel buffers", () => {
    expect(() =>
      prepareImageData({
        data: new Uint8ClampedArray(4),
        width: 2,
        height: 2,
      }),
    ).toThrow("Invalid image data dimensions");
  });
});
