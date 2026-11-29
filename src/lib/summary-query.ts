import { z } from "zod";

/** `cycle` is the YYYY-MM month the cycle starts in; none means the current. */
export const summaryQuerySchema = z
  .object({
    cycle: z
      .string()
      .regex(/^20\d{2}-(?:0[1-9]|1[0-2])$/)
      .optional(),
  })
  .strict();

export function summaryPdfFileName(cycleKey: string) {
  return `moneyx-summary-${cycleKey}.pdf`;
}
