#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB="${TEST_DATABASE_NAME:-sharelinks_test}"

if ! command -v psql >/dev/null 2>&1; then
  echo "psql is required. Install PostgreSQL, or use local Supabase and point tests at it." >&2
  exit 1
fi

psql -d postgres -v ON_ERROR_STOP=1 -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${DB}' AND pid <> pg_backend_pid();" >/dev/null
psql -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS ${DB};"
psql -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE ${DB};"
psql -d "$DB" -v ON_ERROR_STOP=1 -f "$ROOT/tests/auth-stub.sql"
for migration in "$ROOT"/supabase/migrations/*.sql; do
  psql -d "$DB" -v ON_ERROR_STOP=1 -f "$migration"
done

echo "Test database ${DB} is ready."
