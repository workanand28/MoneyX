-- Supabase exposes the public schema over its REST API to anyone holding the
-- publishable key. MoneyX only reads data through Prisma as the table owner, so
-- deny every API role: RLS on with no policies, and no grants.
DO $$
DECLARE
  table_name text;
  api_role text;
BEGIN
  FOR table_name IN
    SELECT tablename FROM pg_tables WHERE schemaname = current_schema()
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
  END LOOP;

  -- These roles exist on Supabase but not on plain PostgreSQL (local, CI).
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM %I', current_schema(), api_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON TABLES FROM %I', current_schema(), api_role);
    END IF;
  END LOOP;
END $$;

-- True Spend reads Share rows, so a bill that was never split needs one share
-- for its owner covering the full total.
INSERT INTO "Share" ("id", "billId", "userId", "sharePaise")
SELECT 'owner-' || bill."id", bill."id", bill."userId", bill."totalPaise"
FROM "Bill" AS bill
WHERE NOT EXISTS (SELECT 1 FROM "Share" AS share WHERE share."billId" = bill."id");
