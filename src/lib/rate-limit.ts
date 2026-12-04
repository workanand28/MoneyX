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

/** Other changes: goals, savings, income, categories, groups and payments. */
export const WRITE_LIMIT = { limit: 300, windowSeconds: 10 * 60 };
/** Summaries and PDFs, which take the most work to build. */
export const REPORT_LIMIT = { limit: 30, windowSeconds: 10 * 60 };

/** A 429 response when a key is over its limit, or null. */
async function limitRequests(
  key: string,
  options: { limit: number; windowSeconds: number; cost?: number },
  message: string,
) {
  let result: RateLimitResult;
  try {
    result = await consumeRateLimit(key, options);
  } catch (cause) {
    // A limit that cannot be counted, such as before its table is migrated,
    // must not stop people using the app.
    console.error("Rate limit unavailable:", cause);
    return null;
  }
  if (result.allowed) return null;
  const response = errorResponse(429, "RATE_LIMITED", message);
  response.headers.set("Retry-After", String(result.retryAfterSeconds));
  return response;
}

/** A 429 response when the user is creating bills too fast, or null. */
export function limitBillCreation(userId: string, cost = 1) {
  return limitRequests(
    `bills:${userId}`,
    { ...BILL_CREATION_LIMIT, cost },
    "You are adding bills too quickly. Try again in a few minutes.",
  );
}

/** A 429 response when the user is changing things too fast, or null. */
export function limitWrites(userId: string) {
  return limitRequests(
    `writes:${userId}`,
    WRITE_LIMIT,
    "You are making changes too quickly. Try again in a few minutes.",
  );
}

/** A 429 response when the user asks for too many summaries, or null. */
export function limitReports(userId: string) {
  return limitRequests(
    `reports:${userId}`,
    REPORT_LIMIT,
    "You have opened a lot of summaries. Try again in a few minutes.",
  );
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
