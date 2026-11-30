import { z } from "zod";
import { billUpdateSchema } from "./bills/schema";
import { contributionSchema } from "./planner/schema";

export const MAX_SYNC_OPERATIONS = 100;

/** One offline write. Payloads are checked one by one, so a bad one is isolated. */
export const syncOperationSchema = z
  .object({
    clientId: z.string().uuid(),
    op: z.enum(["bill.create", "bill.update", "contribution.create"]),
    payload: z.unknown(),
  })
  .strict();

export const syncRequestSchema = z
  .array(syncOperationSchema)
  .max(MAX_SYNC_OPERATIONS);

export const offlineContributionSchema = contributionSchema
  .extend({
    goalId: z.string().min(1),
    /** When it was recorded on the device, which may be a cycle ago. */
    contributedAt: z.string().datetime(),
  })
  .strict();

export const offlineBillEditSchema = z
  .object({
    billId: z.string().min(1),
    updatedAt: z.string().datetime(),
    changes: billUpdateSchema,
  })
  .strict();

const syncResultSchema = z.discriminatedUnion("status", [
  // `duplicate` was saved by an earlier attempt; `stale` lost to a newer edit.
  z.object({
    clientId: z.string(),
    status: z.enum(["saved", "duplicate", "stale"]),
    id: z.string(),
  }),
  // Never going to work as it is, so a person has to look at it.
  z.object({
    clientId: z.string(),
    status: z.literal("rejected"),
    message: z.string(),
  }),
  // A temporary failure; the same operation can simply be sent again.
  z.object({ clientId: z.string(), status: z.literal("retry") }),
]);

export const syncResponseSchema = z.object({
  data: z.object({
    results: z.array(syncResultSchema),
    /** Server time in milliseconds once everything was saved. */
    syncedAt: z.number(),
  }),
});

export type SyncOperation = z.infer<typeof syncOperationSchema>;
export type SyncResult = z.infer<typeof syncResultSchema>;
