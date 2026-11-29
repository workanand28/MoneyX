import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";
import { formatRupees } from "./money";
import { buildMonthEndSummary } from "./summary";
import { renderSummaryPdf } from "./summary-pdf";

function build(billCount: number) {
  return buildMonthEndSummary({
    cycleDay: 1,
    now: new Date("2026-11-30T06:30:00.000Z"),
    monthlyIncomePaise: 5_000_000n,
    bills: Array.from({ length: billCount }, (_, index) => ({
      id: String(index),
      // Two bills may share a merchant and amount.
      merchant: index < 2 ? "Café Mocha" : `Merchant ${index}`,
      billDate: "2026-11-18",
      sharePaise: 123_456n,
      items: [{ amountPaise: 100n, categoryName: `Category ${index}` }],
    })),
    goals: [
      {
        id: "ps5",
        name: "PS5",
        targetPaise: 6_999_000n,
        savedPaise: 1_000_000n,
        priority: 1,
      },
    ],
    owedToYou: [{ userId: "r", name: "Rohan", amountPaise: 45_050n }],
  });
}

async function readText(pdf: Uint8Array) {
  const document = await getDocumentProxy(new Uint8Array(pdf));
  return extractText(document, { mergePages: true });
}

describe("summary PDF", () => {
  it("renders the cycle total and every section, with real rupee signs", async () => {
    const summary = build(3);
    const { text } = await readText(await renderSummaryPdf(summary));
    expect(formatRupees(summary.spendPaise)).toBe("₹3,703.68");
    for (const expected of [
      "₹3,703.68",
      "1 Nov 2026 – 30 Nov 2026",
      "Café Mocha",
      "Category 2",
      "Rohan",
      "₹450.50",
      "PS5 · ₹10,000 of ₹69,990 (14%)",
      "suggested ₹46,296.32",
    ]) {
      expect(text).toContain(expected);
    }
  });

  it("renders an empty cycle, and flows many categories onto more pages", async () => {
    const empty = await readText(await renderSummaryPdf(build(0)));
    expect(empty.text).toContain("No spending this cycle.");
    const long = await readText(await renderSummaryPdf(build(60)));
    expect(long.totalPages).toBeGreaterThan(1);
    expect(long.text).toContain("Category 59");
  });
});
