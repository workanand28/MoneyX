import { renderSummaryPdf } from "@/lib/summary-pdf";
import { summaryPdfFileName } from "@/lib/summary-query";
import { readSummaryRequest } from "@/lib/summary-request";

export async function GET(request: Request) {
  const result = await readSummaryRequest(request);
  if ("error" in result) return result.error;
  const pdf = await renderSummaryPdf(result.summary);
  const fileName = summaryPdfFileName(result.summary.cycleKey);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
