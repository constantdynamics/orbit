#!/usr/bin/env bash
# Run the orbit2 SQL tests on a LOCAL Postgres (never on the remote Supabase project).
#
#   supabase/tests/run-orbit2-tests.sh            # uses database orbit_sql_test (dropped and recreated)
#   ORBIT_TEST_DB=my_db supabase/tests/run-orbit2-tests.sh
#
# Connection: PGHOST (default /home/postgres/pgtest), PGPORT (54329), PGUSER (postgres, must be a superuser).
# Steps: recreate the database with an ICU en-US default collation (so the COLLATE "C" tests are meaningful),
# give it Supabase-like roles and default privileges, apply the OLD draft migration, apply the new migration
# twice (idempotency + defensive drops), install dblink (two-session concurrency test), run the tests. Then apply
# the tidy migration (Orbit 2.2) twice and run its tests.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
db="${ORBIT_TEST_DB:-orbit_sql_test}"
export PGHOST="${PGHOST:-/home/postgres/pgtest}" PGPORT="${PGPORT:-54329}" PGUSER="${PGUSER:-postgres}"
psql=(psql -X -q -v ON_ERROR_STOP=1)

case "$db" in
  postgres|template0|template1) echo "refusing to use database $db" >&2; exit 2 ;;
esac

"${psql[@]}" -d postgres -c "drop database if exists \"$db\"" \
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

"${psql[@]}" -d "$db" -f "$here/fixtures/old_20261203000000_orbit2_sync.sql"
"${psql[@]}" -d "$db" -c "set client_min_messages = warning" -f "$root/supabase/migrations/20261204000000_orbit2_e2e_sync.sql"
"${psql[@]}" -d "$db" -c "set client_min_messages = warning" -f "$root/supabase/migrations/20261204000000_orbit2_e2e_sync.sql"
"${psql[@]}" -d "$db" -c "create extension if not exists dblink"
"${psql[@]}" -d "$db" -f "$here/orbit2_e2e_test.sql"
"${psql[@]}" -d "$db" -c "set client_min_messages = warning" -f "$root/supabase/migrations/20261208000000_orbit2_tidy.sql"
"${psql[@]}" -d "$db" -c "set client_min_messages = warning" -f "$root/supabase/migrations/20261208000000_orbit2_tidy.sql"
"${psql[@]}" -d "$db" -f "$here/orbit2_tidy_test.sql"
