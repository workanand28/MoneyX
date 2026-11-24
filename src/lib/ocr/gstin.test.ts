import { describe, expect, it } from "vitest";
import { parseBillLines } from "./parse";

describe("GSTIN parsing and validation", () => {
  it("accepts a structurally valid GSTIN", () => {
    const draft = parseBillLines(["Fresh Mart", "GSTIN: 27ABCDE1234F1Z5"]);

    expect(draft.gstin).toBe("27ABCDE1234F1Z5");
    expect(draft.gstinValid).toBe(true);
  });

  it("rejects malformed GSTINs without applying OCR amount corrections", () => {
    const draft = parseBillLines(["Fresh Mart", "GSTIN: 27ABC0E1234F1Z5"]);

    expect(draft.gstin).toBe("27ABC0E1234F1Z5");
    expect(draft.gstinValid).toBe(false);
  });

  it("keeps a missing GSTIN distinct from an invalid one", () => {
    const draft = parseBillLines(["Fresh Mart"]);

    expect(draft.gstin).toBeNull();
    expect(draft.gstinValid).toBeNull();
  });
});
