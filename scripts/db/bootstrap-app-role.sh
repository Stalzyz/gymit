#!/bin/sh
# Idempotent, least-privilege bootstrap for the runtime database roles.
# Safe on a fresh cluster and safe to re-run against an already-migrated DB.
#
# Required environment:
#   POSTGRES_USER, POSTGRES_DB, APP_DB_ROLE, APP_DB_PASSWORD,
#   PLATFORM_DB_ROLE, PLATFORM_DB_PASSWORD
# Optional:
#   POSTGRES_HOST (host[:port]) for TCP; omit for the local socket.
#   POSTGRES_PORT can be supplied separately when POSTGRES_HOST has no port.
#
# The schema owner (POSTGRES_USER) is the only connection used here; the API and
# worker must never connect with it. This script does NOT grant broad table DML:
# each migration grants DML explicitly to the tenant-owned tables it creates.
set -eu

# Inside Docker the local socket is used. CI/operator hosts reach Postgres over
# TCP with POSTGRES_HOST (optionally host:port) and/or POSTGRES_PORT.
if [ -n "${POSTGRES_HOST:-}" ]; then
  host=$POSTGRES_HOST
  port=${POSTGRES_PORT:-}
  case $host in
    *:*) port=${host##*:}; host=${host%:*} ;;
  esac
  set -- -h "$host"
  if [ -n "$port" ]; then
    set -- "$@" -p "$port"
  fi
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
  -- Enforce the role contract on every run: no superuser, no BYPASSRLS for the
  -- tenant runtime, and BYPASSRLS only for the audited platform role.
  -- psql does not interpolate variables inside dollar-quoted DO bodies, so the
  -- DDL is generated with format() and executed with \\gexec.
  SELECT CASE
           WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_role')
           THEN format('ALTER ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS', :'app_role', :'app_password')
           ELSE format('CREATE ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS', :'app_role', :'app_password')
         END \gexec

  SELECT CASE
           WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'platform_role')
           THEN format('ALTER ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT BYPASSRLS', :'platform_role', :'platform_password')
           ELSE format('CREATE ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT BYPASSRLS', :'platform_role', :'platform_password')
         END \gexec

  -- Re-running against a migrated DB must not leave the P0 broad grant on the
  -- global plan catalogue in place. No-op on a fresh DB (table absent).
  SELECT format('REVOKE INSERT, UPDATE, DELETE ON public.subscription_plans FROM %I', :'app_role')
   WHERE to_regclass('public.subscription_plans') IS NOT NULL \gexec

  GRANT CONNECT ON DATABASE :"dbname" TO :"app_role", :"platform_role";
  GRANT USAGE ON SCHEMA public TO :"app_role", :"platform_role";

  -- Future tables are SELECT-only for the tenant runtime by default; tenant DML
  -- is granted explicitly by the migration that creates each table. The platform
  -- role keeps audited read access to all tables and explicit DML where required.
  ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public
    REVOKE INSERT, UPDATE, DELETE ON TABLES FROM :"app_role";
  ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public
    GRANT SELECT ON TABLES TO :"app_role";
  ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public
    REVOKE INSERT, UPDATE, DELETE ON TABLES FROM :"platform_role";
  ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public
    GRANT SELECT ON TABLES TO :"platform_role";
  ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO :"app_role";
EOSQL
