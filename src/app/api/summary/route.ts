import { NextResponse } from "next/server";
import { serializeSummary } from "@/lib/summary";
import { readSummaryRequest } from "@/lib/summary-request";

export async function GET(request: Request) {
  const result = await readSummaryRequest(request);
  if ("error" in result) return result.error;
  return NextResponse.json({ data: serializeSummary(result.summary) });
}
