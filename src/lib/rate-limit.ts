import { errorResponse } from "./api-response";
import { prisma } from "./prisma";

export const BILL_CREATION_LIMIT = { limit: 200, windowSeconds: 10 * 60 };

type RateLimitResult =
  { allowed: true } | { allowed: false; retryAfterSeconds: number };

/**
 * Counts `cost` uses of a key in the current fixed window. The count lives in
 * Postgres because serverless instances share no memory.
 */
export async function consumeRateLimit(
  key: string,
  options: { limit: number; windowSeconds: number; cost?: number; now?: Date },
): Promise<RateLimitResult> {
  const { limit, windowSeconds, cost = 1, now = new Date() } = options;
  const windowMs = windowSeconds * 1000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  // One atomic statement, so parallel requests cannot both read a low count.
  const { count } = await prisma.rateLimit.upsert({
    where: { key_windowStart: { key, windowStart } },
    create: { key, windowStart, count: cost },
    update: { count: { increment: cost } },
    select: { count: true },
  });
  if (count <= limit) return { allowed: true };
  return {
    allowed: false,
    retryAfterSeconds: Math.max(
      1,
      Math.ceil((windowStart.getTime() + windowMs - now.getTime()) / 1000),
    ),
  };
}

/** A 429 response when the user is creating bills too fast, or null. */
export async function limitBillCreation(userId: string, cost = 1) {
  let result: RateLimitResult;
  try {
    result = await consumeRateLimit(`bills:${userId}`, {
      ...BILL_CREATION_LIMIT,
      cost,
    });
  } catch (cause) {
    // A limit that cannot be counted, such as before its table is migrated,
    // must not stop people saving bills.
    console.error("Rate limit unavailable:", cause);
    return null;
  }
  if (result.allowed) return null;
  const response = errorResponse(
    429,
    "RATE_LIMITED",
    "You are adding bills too quickly. Try again in a few minutes.",
  );
  response.headers.set("Retry-After", String(result.retryAfterSeconds));
  return response;
}

/** Windows older than a day can no longer affect a decision. */
export async function deleteOldRateLimits(now = new Date()) {
  try {
    await prisma.rateLimit.deleteMany({
      where: {
        windowStart: { lt: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
      },
    });
  } catch (cause) {
    // Housekeeping; the next day's run deletes them too.
    console.error("Could not delete old rate limits:", cause);
  }
}
