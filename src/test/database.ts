/**
 * Integration tests that need real Postgres run only when TEST_DATABASE_URL is
 * set to a local, migrated database. Import this before anything that uses
 * Prisma: it decides which database the client connects to.
 */
export const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? "";

if (testDatabaseUrl) {
  const { hostname } = new URL(testDatabaseUrl);
  if (!["localhost", "127.0.0.1"].includes(hostname)) {
    throw new Error("TEST_DATABASE_URL must point at a local database.");
  }
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.DIRECT_URL = testDatabaseUrl;
}
