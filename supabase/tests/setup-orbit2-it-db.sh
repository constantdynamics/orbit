#!/usr/bin/env bash
# Create a fresh LOCAL database for the client integration test (src/sync/__tests__/backend.it.test.ts) and apply
# the orbit2 migration once. Never point this at the remote Supabase project.
#
#   supabase/tests/setup-orbit2-it-db.sh            # database orbit_it (dropped and recreated)
#   ORBIT_IT_DB=my_db supabase/tests/setup-orbit2-it-db.sh
#
# Connection: PGHOST (default /home/postgres/pgtest), PGPORT (54329), PGUSER (postgres, must be a superuser).
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
db="${ORBIT_IT_DB:-orbit_it}"
export PGHOST="${PGHOST:-/home/postgres/pgtest}" PGPORT="${PGPORT:-54329}" PGUSER="${PGUSER:-postgres}"
psql=(psql -X -q -v ON_ERROR_STOP=1)

case "$db" in
  postgres|template0|template1) echo "refusing to use database $db" >&2; exit 2 ;;
esac

"${psql[@]}" -d postgres -c "drop database if exists \"$db\" with (force)" \
  -c "create database \"$db\" template template0 encoding 'UTF8' locale_provider icu icu_locale 'en-US' locale 'C.UTF-8'"

"${psql[@]}" -d "$db" <<'SQL'
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
-- Supabase grants these on everything created in public; the migration must still keep orbit2 closed.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
SQL

"${psql[@]}" -d "$db" -c "set client_min_messages = warning" -f "$root/supabase/migrations/20261204000000_orbit2_e2e_sync.sql"
echo "database $db ready (orbit2 migration applied)"
