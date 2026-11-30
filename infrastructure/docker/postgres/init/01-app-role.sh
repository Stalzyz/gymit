#!/bin/sh
# Runs once on a fresh Postgres data directory. Creates the distinct runtime roles
# required by docs/architecture/MULTI_TENANCY.md §5. The schema owner (POSTGRES_USER)
# is a superuser and must never be used by the API or worker.
set -eu

# Inside Docker the local socket is used. CI sets POSTGRES_HOST to reach the
# service container over TCP; the same bootstrap script serves both cases.
if [ -n "${POSTGRES_HOST:-}" ]; then
  set -- -h "$POSTGRES_HOST"
else
  set --
fi

psql "$@" -v ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  -v app_role="$APP_DB_ROLE" \
  -v app_password="$APP_DB_PASSWORD" \
  -v platform_role="$PLATFORM_DB_ROLE" \
  -v platform_password="$PLATFORM_DB_PASSWORD" \
  -v owner="$POSTGRES_USER" \
  -v dbname="$POSTGRES_DB" <<-EOSQL
  -- Runtime application role: cannot bypass RLS, no schema ownership.
  CREATE ROLE :app_role LOGIN PASSWORD :'app_password'
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;

  -- Platform admin role: audited cross-tenant reads only (BYPASSRLS).
  CREATE ROLE :platform_role LOGIN PASSWORD :'platform_password'
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT BYPASSRLS;

  GRANT CONNECT ON DATABASE :dbname TO :app_role, :platform_role;
  GRANT USAGE ON SCHEMA public TO :app_role, :platform_role;
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO :app_role;
  GRANT SELECT ON ALL TABLES IN SCHEMA public TO :platform_role;
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :app_role;

  -- Future tables created by the schema owner inherit these grants, so a new
  -- Prisma migration cannot accidentally make a table unreadable to the app.
  ALTER DEFAULT PRIVILEGES FOR ROLE :owner IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :app_role;
  ALTER DEFAULT PRIVILEGES FOR ROLE :owner IN SCHEMA public
    GRANT SELECT ON TABLES TO :platform_role;
  ALTER DEFAULT PRIVILEGES FOR ROLE :owner IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO :app_role;
EOSQL
