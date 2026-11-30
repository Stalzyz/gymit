-- The P0 grant gave gym_app INSERT/UPDATE/DELETE on every table, including the
-- global subscription plan catalogue. Plan administration belongs to the
-- platform role; the tenant runtime only needs to read the catalogue.
REVOKE INSERT, UPDATE, DELETE ON public.subscription_plans FROM gym_app;

-- Align default privileges with the same least-privilege contract so any future
-- table created by the schema owner is SELECT-only for the tenant runtime.
-- Tenant DML remains explicitly granted by the migration that creates the table.
DO $$
BEGIN
  EXECUTE format(
    'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE INSERT, UPDATE, DELETE ON TABLES FROM gym_app',
    current_user
  );
  EXECUTE format(
    'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT ON TABLES TO gym_app',
    current_user
  );
END $$;
