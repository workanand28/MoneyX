import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

/**
 * Prisma's built-in engine needs `pgbouncer=true` behind Supabase's
 * transaction pooler, which costs about four network round trips per query
 * (~440 ms from India to Singapore). node-postgres sends each query in one
 * round trip (~90 ms) and is safe behind the pooler.
 */
function connectionString(url: string | undefined) {
  if (!url) return url;
  try {
    const parsed = new URL(url);
    // node-postgres reads `sslmode=require` as "verify the certificate", which
    // Supabase's own CA fails. libpq semantics keep what Prisma did before:
    // encrypted, not verified.
    if (
      parsed.searchParams.get("sslmode") === "require" &&
      !parsed.searchParams.has("uselibpqcompat")
    ) {
      parsed.searchParams.set("uselibpqcompat", "true");
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

function createClient() {
  const adapter = new PrismaPg({
    connectionString: connectionString(process.env.DATABASE_URL),
    // Serverless instances each hold a pool; keep them small. Under a spike
    // Vercel runs many instances at once, and every one of their connections
    // counts against the Supabase pooler's client limit.
    max: Number(process.env.DATABASE_POOL_MAX ?? 5),
    // Without a limit, a request waiting for a busy pool waits until the
    // function itself times out. Failing after a few seconds returns an error
    // the client can retry, and frees the instance for other requests.
    connectionTimeoutMillis: Number(
      process.env.DATABASE_CONNECT_TIMEOUT_MS ?? 10_000,
    ),
    // Hand idle connections back to the pooler soon, so instances that a
    // spike left behind do not hold slots that new instances need.
    idleTimeoutMillis: Number(process.env.DATABASE_IDLE_TIMEOUT_MS ?? 5_000),
    // A suspended instance must not keep the Node process alive for them.
    allowExitOnIdle: true,
  });
  return new PrismaClient({
    adapter,
    // Logging every query slows `next dev`; opt in with PRISMA_LOG_QUERIES=1.
    log:
      process.env.PRISMA_LOG_QUERIES === "1"
        ? ["query", "error", "warn"]
        : ["error", "warn"],
  });
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
