import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migrationsDir = new URL("./migrations/", import.meta.url);
const RLS_BASELINE = "20261130120000_supabase_rls_and_owner_shares";

describe("Supabase row level security", () => {
  it("is enabled by every migration that adds a table", () => {
    const missing = readdirSync(migrationsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name > RLS_BASELINE)
      .flatMap(({ name }) => {
        const sql = readFileSync(
          new URL(`${name}/migration.sql`, migrationsDir),
          "utf8",
        );
        return [...sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?"(\w+)"/g)]
          .map((match) => match[1]!)
          .filter(
            (table) =>
              !sql.includes(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`),
          );
      });

    expect(missing).toEqual([]);
  });

  it("covers all tables that existed when Supabase was connected", () => {
    const sql = readFileSync(
      new URL(`${RLS_BASELINE}/migration.sql`, migrationsDir),
      "utf8",
    );
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
  });
});
