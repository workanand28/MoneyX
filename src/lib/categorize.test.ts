import { describe, expect, it } from "vitest";
import {
  normalizeCategoryKey,
  suggestCategoryId,
  type CategorizationMemory,
} from "./categorize";

const categories = [
  {
    id: "dining",
    keywords: ["chai", "cafe", "food", "water"],
  },
  {
    id: "groceries",
    keywords: ["doodh", "atta", "paneer", "milk", "water bottle"],
  },
  {
    id: "transport",
    keywords: ["cab", "petrol"],
  },
];

const emptyMemory: CategorizationMemory = {
  merchantCategories: {},
  itemCategories: {},
};

describe("category suggestions", () => {
  it.each([
    ["Doodh 1L", "groceries"],
    ["chakki atta", "groceries"],
    ["Paneer", "groceries"],
    ["Masala Chai", "dining"],
    ["Water bottle", "groceries"],
    ["Water service", "dining"],
  ])("matches English and Hinglish keywords in %s", (itemName, expected) => {
    expect(suggestCategoryId(itemName, categories, emptyMemory)).toBe(expected);
  });

  it("uses the longest matching keyword and avoids partial-word false positives", () => {
    expect(suggestCategoryId("water", categories, emptyMemory)).toBe("dining");
    expect(suggestCategoryId("cabbage", categories, emptyMemory)).toBe("");
  });

  it("prefers an item rule over merchant memory and keyword matching", () => {
    const memory: CategorizationMemory = {
      merchantCategories: { "fresh mart": "dining" },
      itemCategories: { doodh: "transport" },
    };

    expect(suggestCategoryId("Doodh", categories, memory, "Fresh Mart")).toBe(
      "transport",
    );
  });

  it("uses merchant memory before keywords and supports an uncategorized item rule", () => {
    const memory: CategorizationMemory = {
      merchantCategories: { "fresh mart": "dining" },
      itemCategories: { doodh: null },
    };

    expect(suggestCategoryId("Paneer", categories, memory, "Fresh Mart")).toBe(
      "dining",
    );
    expect(suggestCategoryId("Doodh", categories, memory)).toBe("");
  });

  it("normalizes keys consistently for case and whitespace", () => {
    expect(normalizeCategoryKey("  Fresh   MART ")).toBe("fresh mart");
  });
});
