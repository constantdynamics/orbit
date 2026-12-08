-- Self-checking SQL tests for supabase/migrations/20261208000000_orbit2_tidy.sql (rate limits of orbit-tidy).
--
-- Run with supabase/tests/run-orbit2-tests.sh, after the e2e tests (both migrations applied). Every check is an
-- ASSERT; psql runs with ON_ERROR_STOP=1. NEVER run this against the remote Supabase project.

\set ON_ERROR_STOP 1
set client_min_messages = notice;

drop schema if exists tt cascade;
create schema tt;

create function tt.b64u(p bytea) returns text language sql immutable as $$
  select translate(rtrim(replace(encode(p, 'base64'), E'\n', ''), '='), '+/', '-_') $$;
create function tt.auth(p_i int) returns text language sql immutable as $$
  select tt.b64u(sha256(convert_to('tidy' || p_i, 'UTF8'))) $$;
create function tt.space(p_i int) returns uuid language plpgsql as $$
begin
  delete from orbit2.counters where bucket = 'create_space';
  return (public.orbit2_create_space(tt.auth(p_i))::jsonb ->> 'space')::uuid;
end $$;
-- SQLSTATE of a statement, or null when it succeeds (its effects are rolled back on error, like an RPC)
create function tt.err(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate;
end $$;
create function tt.bump(p_space uuid, p_auth text) returns text language sql as $$
  select tt.err(format('select public.orbit2_tidy_bump(%L::uuid, %L)', p_space, p_auth)) $$;
create function tt.count(p_bucket text) returns int language sql stable as $$
  select coalesce(sum(n), 0)::int from orbit2.counters where bucket = p_bucket $$;
create table tt.limits_default as select * from orbit2.limits;
create function tt.reset() returns void language plpgsql as $$
begin
  delete from orbit2.counters where bucket like 'tidy\_%';
  update orbit2.limits l set value = d.value from tt.limits_default d where d.name = l.name;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 0. Shape and privileges
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare r record; n int := 0;
begin
  select p.prosecdef, p.proconfig, p.prorettype::regtype::text as rt into r
    from pg_proc p where p.oid = 'public.orbit2_tidy_bump(uuid,text)'::regprocedure;
  assert r.prosecdef, 'tidy_bump must be security definer';
  assert r.rt = 'json', 'tidy_bump must return json';
  assert r.proconfig @> array['search_path=""', 'statement_timeout=15s'], 'tidy_bump settings';

  assert (select value from orbit2.limits where name = 'tidy_per_hour_space') = 20, 'default hourly limit';
  assert (select value from orbit2.limits where name = 'tidy_per_day_space') = 100, 'default daily limit';
  assert (select value from orbit2.limits where name = 'tidy_per_day_total') = 400, 'default total limit';

  -- Only the service role (the Edge Function) may call it.
  assert not has_function_privilege('anon', 'public.orbit2_tidy_bump(uuid,text)', 'execute'), 'anon must not execute tidy_bump';
  assert not has_function_privilege('authenticated', 'public.orbit2_tidy_bump(uuid,text)', 'execute'), 'authenticated must not execute tidy_bump';
  assert has_function_privilege('service_role', 'public.orbit2_tidy_bump(uuid,text)', 'execute'), 'service_role must execute tidy_bump';
  drop role if exists orbit2_tidy_nobody;
  create role orbit2_tidy_nobody nologin;
  assert not has_function_privilege('orbit2_tidy_nobody', 'public.orbit2_tidy_bump(uuid,text)', 'execute'), 'PUBLIC must not execute tidy_bump';
  drop role orbit2_tidy_nobody;

  -- The 13 sync functions keep their anon grants; tidy_bump is the only extra public orbit2 function.
  for r in select p.oid::regprocedure::text as fn from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname like 'orbit2\_%' and p.proname <> 'orbit2_tidy_bump' loop
    n := n + 1;
    assert has_function_privilege('anon', r.fn, 'execute'), 'anon must still execute ' || r.fn;
  end loop;
  assert n = 13, format('expected 13 anon orbit2 functions, found %s', n);
  raise notice 'PASS: tidy 0 shape and privileges';
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Auth and limits
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare a uuid; b uuid; c uuid; i int;
begin
  perform tt.reset();
  a := tt.space(1); b := tt.space(2); c := tt.space(3);

  -- bad credentials: 28000, nothing counted
  assert tt.bump(a, tt.auth(2)) = '28000', 'wrong auth';
  assert tt.bump(a, 'short') = '28000', 'malformed auth';
  assert tt.bump(gen_random_uuid(), tt.auth(1)) = '28000', 'unknown space';
  assert tt.count('tidy_total') = 0, 'a rejected auth counts nothing';

  -- a good call returns {ok: true}
  assert public.orbit2_tidy_bump(a, tt.auth(1))::jsonb = '{"ok": true}'::jsonb, 'ok';
  assert tt.count('tidy_hour:' || a) = 1 and tt.count('tidy_day:' || a) = 1 and tt.count('tidy_total') = 1, 'counted';

  -- hourly cap per space; a rejected call rolls back all three counters
  update orbit2.limits set value = 3 where name = 'tidy_per_hour_space';
  assert tt.bump(a, tt.auth(1)) is null and tt.bump(a, tt.auth(1)) is null, 'calls 2 and 3';
  assert tt.bump(a, tt.auth(1)) = 'OR429', 'call 4 is over the hourly cap';
  assert tt.count('tidy_hour:' || a) = 3 and tt.count('tidy_day:' || a) = 3 and tt.count('tidy_total') = 3, 'rejected call not counted';
  assert tt.bump(b, tt.auth(2)) is null, 'another space is not limited by space a';

  -- daily cap per space
  perform tt.reset();
  update orbit2.limits set value = 2 where name = 'tidy_per_day_space';
  assert tt.bump(b, tt.auth(2)) is null and tt.bump(b, tt.auth(2)) is null, 'two calls a day';
  assert tt.bump(b, tt.auth(2)) = 'OR429', 'third call over the daily cap';

  -- global daily cap over all spaces
  perform tt.reset();
  update orbit2.limits set value = 3 where name = 'tidy_per_day_total';
  for i in 1..3 loop
    assert tt.bump(case when i = 2 then b else c end, tt.auth(case when i = 2 then 2 else 3 end)) is null, 'total call ' || i;
  end loop;
  assert tt.bump(a, tt.auth(1)) = 'OR429', 'global cap reached for every space';

  perform tt.reset();
  delete from orbit2.spaces where id in (a, b, c);
  raise notice 'PASS: tidy 1 auth and limits';
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. As the API roles
-- ---------------------------------------------------------------------------------------------------------------
create table tt.v (id uuid not null);
insert into tt.v select tt.space(9);
grant usage on schema tt to anon, service_role;
grant execute on all functions in schema tt to anon, service_role;
grant select on all tables in schema tt to anon, service_role;
set role anon;
do $$
begin
  assert current_user = 'anon';
  assert tt.bump((select id from tt.v), tt.auth(9)) = '42501', 'anon gets permission denied';
end $$;
reset role;
set role service_role;
do $$
begin
  assert current_user = 'service_role';
  assert tt.bump((select id from tt.v), tt.auth(9)) is null, 'service_role may call it';
end $$;
reset role;
select tt.reset();
delete from orbit2.spaces where id = (select id from tt.v);
drop schema tt cascade;
do $$ begin raise notice 'ALL ORBIT2 TIDY SQL TESTS PASSED'; end $$;
