import { describe, expect, it } from "vitest";
import { getResizedDimensions, MAX_BILL_IMAGE_EDGE } from "./bill-image";

describe("bill image dimensions", () => {
  it("scales landscape and portrait images to a 1600-pixel long edge", () => {
    expect(getResizedDimensions(4000, 3000)).toEqual({
      width: 1600,
      height: 1200,
    });
    expect(getResizedDimensions(1200, 2400)).toEqual({
      width: 800,
      height: 1600,
    });
  });

  it("does not enlarge smaller images", () => {
    expect(getResizedDimensions(800, 600)).toEqual({ width: 800, height: 600 });
    expect(getResizedDimensions(500, 300, MAX_BILL_IMAGE_EDGE)).toEqual({
      width: 500,
      height: 300,
    });
  });

  it.each([
    [0, 100],
    [100, 0],
    [Number.NaN, 100],
    [100, Number.POSITIVE_INFINITY],
  ])("rejects invalid source dimensions: %s × %s", (width, height) => {
    expect(() => getResizedDimensions(width, height)).toThrow(
      "Image dimensions and maximum edge must be positive",
    );
  });

  it("rejects an invalid maximum edge", () => {
    expect(() => getResizedDimensions(100, 100, 0)).toThrow(
      "Image dimensions and maximum edge must be positive",
    );
  });
});
