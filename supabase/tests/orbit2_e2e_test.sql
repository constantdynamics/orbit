-- Self-checking SQL tests for supabase/migrations/20261204000000_orbit2_e2e_sync.sql (PROTOCOL v2 §4 and §6.3).
--
-- Run with supabase/tests/run-orbit2-tests.sh (fresh local database, old draft migration applied first, the new
-- migration applied twice, dblink installed). Every check is an ASSERT; psql runs with ON_ERROR_STOP=1, so the
-- first failing check aborts with a non-zero exit code. Each section ends with a "PASS:" notice.
--
-- NEVER run this against the remote Supabase project: it changes limits, counters and data.

\set ON_ERROR_STOP 1
set client_min_messages = notice;

-- ---------------------------------------------------------------------------------------------------------------
-- Test helpers (schema t; dropped and recreated on every run)
-- ---------------------------------------------------------------------------------------------------------------
drop schema if exists t cascade;
create schema t;

-- key/value store to pass values between top-level statements (each statement is its own transaction)
create table t.s (name text primary key, v text not null);
create function t.put(p_name text, p_v text) returns text language sql as $$
  insert into t.s values (p_name, p_v) on conflict (name) do update set v = excluded.v returning v $$;
create function t.get(p_name text) returns text language sql stable as $$ select v from t.s where name = p_name $$;

-- SQLSTATE of a statement, or null when it succeeds (its effects are rolled back on error, like an RPC)
create function t.err(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate;
end $$;

-- like t.err, but ALWAYS rolls back the statement's effects (for "this call is accepted" checks)
create function t.try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  raise sqlstate 'TSTOK';
exception
  when sqlstate 'TSTOK' then return null;
  when others then return sqlstate;
end $$;

create function t.b64u(p bytea) returns text language sql immutable as $$
  select translate(rtrim(replace(encode(p, 'base64'), E'\n', ''), '='), '+/', '-_') $$;
create function t.auth(p_i int) returns text language sql immutable as $$
  select t.b64u(sha256(convert_to('auth' || p_i, 'UTF8'))) $$;                       -- 43 chars
create function t.k(p_i int) returns text language sql immutable as $$
  select substr(t.b64u(sha256(convert_to('k' || p_i, 'UTF8'))), 1, 32) $$;           -- 32 chars
create function t.nonce(p_i int) returns text language sql immutable as $$
  select t.b64u(substr(sha256(convert_to('n' || p_i, 'UTF8')), 1, 16)) $$;           -- 22 chars
create function t.msg(p_i int) returns text language sql immutable as $$
  select t.b64u(sha256(convert_to('m' || p_i, 'UTF8'))) $$;                          -- 43 chars
create function t.tag(p_i int) returns text language sql immutable as $$
  select t.b64u(sha512(convert_to('t' || p_i, 'UTF8'))) $$;                          -- 86 chars
create function t.blob(p_len int, p_fill text default 'A') returns text language sql immutable as $$
  select '1.' || repeat(p_fill, p_len - 2) $$;
create function t.ts(p_off interval default '0'::interval) returns text language sql stable as $$
  select to_char((now() + p_off) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;
create function t.doc(p_k text, p_u text, p_b text) returns jsonb language sql immutable as $$
  select jsonb_build_object('k', p_k, 'updated_at', p_u, 'blob', p_b) $$;

-- new space with auth t.auth(p_i); counters are reset first so rate limits never interfere with setup
create function t.space(p_i int) returns uuid language plpgsql as $$
begin
  delete from orbit2.counters where bucket = 'create_space';
  return (public.orbit2_create_space(t.auth(p_i))::jsonb ->> 'space')::uuid;
end $$;

create table t.limits_default as select * from orbit2.limits;
create function t.reset() returns void language plpgsql as $$
begin
  delete from orbit2.counters where true;
  update orbit2.limits l set value = d.value from t.limits_default d where d.name = l.name;
end $$;

-- accounting invariants that must hold after every section
create function t.invariants() returns void language plpgsql as $$
declare bad int;
begin
  select count(*) into bad from orbit2.spaces s
   where s.doc_count <> (select count(*) from orbit2.docs d where d.space_id = s.id)
      or s.bytes <> (select coalesce(sum(length(d.blob)), 0) from orbit2.docs d where d.space_id = s.id)
      or s.rev < (select coalesce(max(d.rev), 0) from orbit2.docs d where d.space_id = s.id);
  assert bad = 0, format('space counters out of sync for %s spaces', bad);
  assert (select bytes from orbit2.totals) = (select coalesce(sum(bytes), 0) from orbit2.spaces),
    format('totals %s <> sum(spaces.bytes) %s', (select bytes from orbit2.totals),
           (select coalesce(sum(bytes), 0) from orbit2.spaces));
  assert (select docs from orbit2.totals) = (select coalesce(sum(doc_count), 0) from orbit2.spaces),
    format('totals.docs %s <> sum(spaces.doc_count) %s', (select docs from orbit2.totals),
           (select coalesce(sum(doc_count), 0) from orbit2.spaces));
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 0. Migration shape: old draft objects gone, settings on every function, RLS, privileges
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare r record; n int := 0;
begin
  assert to_regclass('orbit2.pair_codes') is null, 'orbit2.pair_codes must be dropped';
  assert to_regclass('orbit2.rev_seq') is null, 'orbit2.rev_seq must be dropped';
  assert to_regprocedure('public.orbit2_make_code(uuid,text)') is null, 'old make_code must be dropped';
  assert to_regprocedure('public.orbit2_redeem_code(text)') is null, 'old redeem_code must be dropped';
  assert to_regprocedure('orbit2.check_key(uuid,text)') is null, 'old check_key must be dropped';
  assert not exists (select 1 from information_schema.columns where table_schema = 'orbit2' and table_name = 'docs'
                      and column_name in ('coll', 'id', 'data')), 'old docs shape must be gone';
  -- the old p_secret parameter names are gone (old clients get PGRST202)
  assert not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'orbit2%'
                      and 'p_secret' = any (proargnames)), 'p_secret parameters must be gone';

  for r in select p.oid, p.proname, p.prosecdef, p.proconfig, p.prorettype::regtype::text as rt, p.prolang
             from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'orbit2\_%' loop
    n := n + 1;
    assert r.prosecdef, r.proname || ' must be security definer';
    assert r.rt = 'json', r.proname || ' must return json, got ' || r.rt;
    assert r.proconfig @> array['search_path=""', 'statement_timeout=15s'],
      r.proname || ' settings: ' || coalesce(r.proconfig::text, 'null');
    assert r.prolang = (select oid from pg_language where lanname = 'plpgsql'), r.proname || ' must be plpgsql';
  end loop;
  assert n = 13, format('expected 13 public orbit2 functions, found %s', n);

  for r in select p.proname, p.proconfig from pg_proc p where p.pronamespace = 'orbit2'::regnamespace loop
    assert r.proconfig @> array['search_path=""'], 'orbit2.' || r.proname || ' needs search_path = ''''';
  end loop;

  for r in select c.relname, c.relrowsecurity from pg_class c
            where c.relnamespace = 'orbit2'::regnamespace and c.relkind = 'r' loop
    assert r.relrowsecurity, 'RLS must be enabled on orbit2.' || r.relname;
    assert not exists (select 1 from pg_policy where polrelid = ('orbit2.' || r.relname)::regclass),
      'no policies expected on orbit2.' || r.relname;
  end loop;
  assert (select count(*) from pg_class where relnamespace = 'orbit2'::regnamespace and relkind = 'r') = 6;
  raise notice 'PASS: 0 migration shape (drops, settings, RLS)';
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Privileges: no table access for API roles, EXECUTE only on the public functions
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare r record; role text;
begin
  drop role if exists orbit2_test_nobody;
  create role orbit2_test_nobody nologin;
  foreach role in array array['anon', 'authenticated', 'orbit2_test_nobody'] loop
    assert not has_schema_privilege(role, 'orbit2', 'usage'), role || ' must not use schema orbit2';
    for r in select c.oid::regclass::text as rel from pg_class c
              where c.relnamespace = 'orbit2'::regnamespace and c.relkind = 'r' loop
      assert not has_table_privilege(role, r.rel, 'select, insert, update, delete, truncate, references, trigger'),
        format('%s must have no privileges on %s', role, r.rel);
    end loop;
    for r in select p.oid::regprocedure::text as fn from pg_proc p where p.pronamespace = 'orbit2'::regnamespace loop
      assert not has_function_privilege(role, r.fn, 'execute'), format('%s must not execute %s', role, r.fn);
    end loop;
  end loop;
  for r in select p.oid::regprocedure::text as fn from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname like 'orbit2\_%' loop
    assert has_function_privilege('anon', r.fn, 'execute'), 'anon must execute ' || r.fn;
    assert has_function_privilege('authenticated', r.fn, 'execute'), 'authenticated must execute ' || r.fn;
    assert not has_function_privilege('orbit2_test_nobody', r.fn, 'execute'), 'PUBLIC must not execute ' || r.fn;
  end loop;
  drop role orbit2_test_nobody;
  raise notice 'PASS: 1 privileges';
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. create / check / delete
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare s uuid; s2 uuid; r jsonb; tot bigint;
begin
  perform t.reset();
  r := public.orbit2_create_space(t.auth(1))::jsonb;
  assert r ->> 'space' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', 'canonical uuid: ' || r::text;
  assert (select count(*) from jsonb_object_keys(r)) = 1, 'create_space returns only {space}';
  s := (r ->> 'space')::uuid;
  assert (select secret_hash from orbit2.spaces where id = s) = sha256(convert_to(t.auth(1), 'UTF8')),
    'only sha256(auth) is stored';
  r := public.orbit2_check(s, t.auth(1))::jsonb;
  assert r = '{"docs":0,"bytes":0,"rev":0}'::jsonb, 'check on new space: ' || r::text;

  -- the same auth twice, malformed auth
  assert t.err(format('select public.orbit2_create_space(%L)', t.auth(1))) = '22023', 'duplicate auth';
  assert t.err('select public.orbit2_create_space(null)') = '22023', 'null auth';
  assert t.err(format('select public.orbit2_create_space(%L)', left(t.auth(2), 42))) = '22023', '42 chars';
  assert t.err(format('select public.orbit2_create_space(%L)', t.auth(2) || 'A')) = '22023', '44 chars';
  assert t.err(format('select public.orbit2_create_space(%L)', left(t.auth(2), 42) || '=')) = '22023', 'padding';
  assert t.err(format('select public.orbit2_create_space(%L)', left(t.auth(2), 42) || '+')) = '22023', 'plus';
  assert t.err(format('select public.orbit2_create_space(%L)', left(t.auth(2), 42) || E'\n')) = '22023', 'newline';

  -- delete with documents and a pairing: cascades, totals follow
  s2 := t.space(2);
  r := public.orbit2_push(s2, t.auth(2), jsonb_build_array(t.doc(t.k(1), t.ts(), t.blob(100)),
                                                        t.doc(t.k(2), t.ts(), t.blob(50))))::jsonb;
  assert r -> 'results' = '["ok","ok"]'::jsonb, r::text;
  r := public.orbit2_pair_open(s2, t.auth(2), t.nonce(1), t.msg(1))::jsonb;
  tot := (select bytes from orbit2.totals);
  r := public.orbit2_delete_space(s2, t.auth(2))::jsonb;
  assert r = '{"ok":true}'::jsonb, 'delete returns {ok:true}: ' || r::text;
  assert not exists (select 1 from orbit2.docs where space_id = s2), 'docs cascade';
  assert not exists (select 1 from orbit2.pairings where space_id = s2), 'pairings cascade';
  assert (select bytes from orbit2.totals) = tot - 150, 'totals decrease by the deleted bytes';
  assert t.err(format('select public.orbit2_check(%L, %L)', s2, t.auth(2))) = '28000', 'deleted space is gone';
  assert t.err(format('select public.orbit2_delete_space(%L, %L)', s2, t.auth(2))) = '28000', 'delete twice';
  perform t.put('s1', s::text);
  perform t.invariants();
  raise notice 'PASS: 2 create/check/delete';
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Auth failures give 28000 on every authenticated function
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare
  s uuid := t.get('s1')::uuid;
  calls text[] := array[
    'select public.orbit2_check(%L::uuid, %L)',
    'select public.orbit2_push(%L::uuid, %L, ''[]''::jsonb)',
    'select public.orbit2_pull(%L::uuid, %L, 0, 10)',
    'select public.orbit2_delete_space(%L::uuid, %L)',
    'select public.orbit2_pair_open(%L::uuid, %L, ''' || t.nonce(1) || ''', ''' || t.msg(1) || ''')',
    'select public.orbit2_pair_poll(%L::uuid, %L, ''ABC'')',
    'select public.orbit2_pair_deliver(%L::uuid, %L, ''ABC'', ''' || t.msg(2) || ''', ''1.AAAA'')',
    'select public.orbit2_pair_reject(%L::uuid, %L, ''ABC'', ''' || t.msg(2) || ''')',
    'select public.orbit2_pair_close(%L::uuid, %L, ''ABC'')'];
  bad_auths text[] := array[t.auth(99), left(t.auth(1), 42), t.auth(1) || 'A', left(t.auth(1), 42) || '=',
                            lower(t.auth(1)), ' ' || left(t.auth(1), 42), ''];
  c text; a text;
begin
  perform t.reset();
  assert lower(t.auth(1)) <> t.auth(1), 'test premise: auth(1) has upper case letters';
  foreach c in array calls loop
    foreach a in array bad_auths loop
      assert t.err(format(c, s, a)) = '28000', format('wrong/malformed auth %L: %s', a, c);
    end loop;
    assert t.err(format(c, s, null)) = '28000', 'null auth: ' || c;
    assert t.err(format(c, gen_random_uuid(), t.auth(1))) = '28000', 'unknown space: ' || c;
    assert t.err(format(c, null, t.auth(1))) = '28000', 'null space: ' || c;
    assert t.try(format(c, s, t.auth(1))) is distinct from '28000', 'right auth passes: ' || c;
  end loop;
  -- the auth failures above changed nothing
  assert exists (select 1 from orbit2.spaces where id = s), 'space survives failed deletes';
  assert t.err(format('select public.orbit2_check(%L::uuid, %L)', s, t.auth(1))) is null;
  raise notice 'PASS: 3 auth failures (28000)';
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Push validation per item, batch limits (OR413), malformed p_docs (22023)
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare
  s uuid := t.space(4); a text := t.auth(4);
  docs jsonb; r jsonb; expected jsonb; big jsonb; i int;
begin
  perform t.reset();
  docs := jsonb_build_array(
    t.doc(t.k(1), t.ts(), t.blob(10)),                                   -- ok
    42, '"str"'::jsonb, '[1]'::jsonb, 'null'::jsonb, '{}'::jsonb,         -- invalid: not an object / empty
    t.doc(left(t.k(2), 31), t.ts(), t.blob(10)),                         -- k 31
    t.doc(t.k(2) || 'A', t.ts(), t.blob(10)),                            -- k 33
    t.doc(left(t.k(2), 31) || '+', t.ts(), t.blob(10)),                  -- k bad char
    jsonb_build_object('k', 12345, 'updated_at', t.ts(), 'blob', t.blob(10)),   -- k not a string
    jsonb_build_object('updated_at', t.ts(), 'blob', t.blob(10)),        -- k missing
    t.doc(t.k(3), left(t.ts(), 23) || 'z', t.blob(10)),                  -- ".000z"
    t.doc(t.k(3), left(t.ts(), 19) || 'Z', t.blob(10)),                  -- no millis
    t.doc(t.k(3), '2026-02-30T10:00:00.000Z', t.blob(10)),               -- impossible date
    t.doc(t.k(3), '2026-13-01T10:00:00.000Z', t.blob(10)),               -- month 13
    t.doc(t.k(3), '2026-01-01T24:00:00.000Z', t.blob(10)),               -- hour 24
    t.doc(t.k(3), '2026-01-01T10:00:60.000Z', t.blob(10)),               -- second 60
    t.doc(t.k(3), '2026-01-01T10:00:00.000+00:00', t.blob(10)),          -- offset form
    t.doc(t.k(3), ' ' || t.ts(), t.blob(10)),                            -- leading space
    jsonb_build_object('k', t.k(3), 'updated_at', 1767261600000, 'blob', t.blob(10)), -- number
    t.doc(t.k(3), t.ts(), '2.AAAA'),                                     -- newer blob version
    t.doc(t.k(3), t.ts(), '1.'),                                         -- empty payload
    t.doc(t.k(3), t.ts(), '1.AAAA=='),                                   -- padding
    t.doc(t.k(3), t.ts(), '1.AA+/'),                                     -- base64, not base64url
    t.doc(t.k(3), t.ts(), t.blob(65537)),                                -- oversize
    jsonb_build_object('k', t.k(3), 'updated_at', t.ts(), 'blob', 17),   -- blob not a string
    t.doc(t.k(4), t.ts(), t.blob(65536)),                                -- exactly the max: ok
    t.doc(t.k(5), t.ts(interval '6 minutes'), t.blob(10)),               -- clock
    t.doc(t.k(6), t.ts(interval '5 minutes 1 second'), t.blob(10)),      -- clock
    t.doc(t.k(7), t.ts(interval '4 minutes'), t.blob(10)),               -- ok (within 5 minutes)
    t.doc(t.k(8), '2020-02-29T23:59:59.999Z', t.blob(10)),               -- ok (leap day, old)
    t.doc(t.k(1), t.ts(), t.blob(10)) || '{"extra": true}'::jsonb        -- ok: extra keys ignored, same version
  );
  expected := '["ok","invalid","invalid","invalid","invalid","invalid","invalid","invalid","invalid","invalid",
                "invalid","invalid","invalid","invalid","invalid","invalid","invalid","invalid","invalid","invalid",
                "invalid","invalid","invalid","invalid","invalid","invalid","ok","clock","clock","ok","ok","ok"]'::jsonb;
  r := public.orbit2_push(s, a, docs)::jsonb;
  assert jsonb_array_length(r -> 'results') = jsonb_array_length(docs), 'one result per item';
  assert r -> 'results' = expected, 'per-item results: ' || (r -> 'results')::text;
  assert (r ->> 'rev')::bigint = 4, 'rev = number of applied items: ' || r::text;
  assert (select count(*) from orbit2.docs where space_id = s) = 4;
  assert (select rev from orbit2.docs where space_id = s and k = t.k(8)) = 4, 'applied item i gets base + i';

  -- malformed p_docs
  assert t.err(format('select public.orbit2_push(%L, %L, %L::jsonb)', s, a, '{"k":1}')) = '22023', 'object';
  assert t.err(format('select public.orbit2_push(%L, %L, %L::jsonb)', s, a, '"x"')) = '22023', 'string';
  assert t.err(format('select public.orbit2_push(%L, %L, null)', s, a)) = '22023', 'null';
  r := public.orbit2_push(s, a, '[]')::jsonb;
  assert r = '{"results":[],"rev":4}'::jsonb, 'empty batch: ' || r::text;

  -- OR413: more than 500 items / more than 1 MB
  select jsonb_agg(t.doc(t.k(1000 + g), t.ts(), t.blob(10))) into big from generate_series(1, 501) g;
  assert t.err(format('select public.orbit2_push(%L, %L, %L::jsonb)', s, a, big)) = 'OR413', '501 items';
  big := big - 500;                        -- remove the last element: 500 items
  r := public.orbit2_push(s, a, big)::jsonb;
  assert jsonb_array_length(r -> 'results') = 500 and not (r -> 'results') @> '["invalid"]', '500 items accepted';
  select jsonb_agg(t.doc(t.k(2000 + g), t.ts(), t.blob(65536))) into big from generate_series(1, 17) g;
  assert octet_length(big::text) > 1048576;
  assert t.err(format('select public.orbit2_push(%L, %L, %L::jsonb)', s, a, big)) = 'OR413', '> 1 MB';
  big := big - 16 - 15;                    -- 15 items, just under 1 MB
  assert octet_length(big::text) <= 1048576;
  r := public.orbit2_push(s, a, big)::jsonb;
  assert jsonb_array_length(r -> 'results') = 15 and not (r -> 'results') @> '["invalid"]', '15 x 64 KiB accepted';
  -- the size limit comes from orbit2.limits
  update orbit2.limits set value = 200 where name = 'push_max_bytes';
  assert t.err(format('select public.orbit2_push(%L, %L, %L::jsonb)', s, a,
                      jsonb_build_array(t.doc(t.k(9), t.ts(), t.blob(200))))) = 'OR413', 'lowered byte cap';
  perform t.reset();
  perform t.invariants();
  raise notice 'PASS: 4 push validation, OR413, 22023';
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 5. Last-writer-wins with COLLATE "C": ties, stale, newer, duplicates in one batch, the ".000z" trap
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare
  s uuid := t.space(5); a text := t.auth(5); r jsonb; rev0 bigint;
  t1 text := '2026-01-01T00:00:00.000Z';
begin
  perform t.reset();
  -- the trap is real in this database: the default collation (ICU en-US) and "C" disagree on these strings
  assert (select datlocprovider from pg_database where datname = current_database()) = 'i', 'test DB uses ICU';
  assert not ('2026-01-01T00:00:00.000Z' < '2026-01-01T00:00:00.000z'), 'ICU en-US: Z is not < z';
  assert '2026-01-01T00:00:00.000Z' < '2026-01-01T00:00:00.000z' collate "C", 'C: Z < z';

  r := public.orbit2_push(s, a, jsonb_build_array(t.doc(t.k(1), t1, t.blob(10, 'A'))))::jsonb;
  assert r = '{"results":["ok"],"rev":1}'::jsonb, r::text;
  -- tie: same updated_at, other blob ⇒ ok, no-op (server copy stays, rev unchanged)
  r := public.orbit2_push(s, a, jsonb_build_array(t.doc(t.k(1), t1, t.blob(10, 'B'))))::jsonb;
  assert r = '{"results":["ok"],"rev":1}'::jsonb, 'tie: ' || r::text;
  assert (select blob from orbit2.docs where space_id = s and k = t.k(1)) = t.blob(10, 'A'), 'tie keeps server copy';
  -- older ⇒ stale
  r := public.orbit2_push(s, a, jsonb_build_array(t.doc(t.k(1), '2025-12-31T23:59:59.999Z', t.blob(10, 'C'))))::jsonb;
  assert r = '{"results":["stale"],"rev":1}'::jsonb, 'older: ' || r::text;
  -- lowercase z never reaches the comparison
  r := public.orbit2_push(s, a, jsonb_build_array(t.doc(t.k(1), '2026-01-01T00:00:00.000z', t.blob(10, 'D'))))::jsonb;
  assert r -> 'results' = '["invalid"]', '.000z: ' || r::text;
  -- 1 ms newer ⇒ ok, updated, new rev
  r := public.orbit2_push(s, a, jsonb_build_array(t.doc(t.k(1), '2026-01-01T00:00:00.001Z', t.blob(12, 'E'))))::jsonb;
  assert r = '{"results":["ok"],"rev":2}'::jsonb, 'newer: ' || r::text;
  assert (select (updated_at, blob, rev) = ('2026-01-01T00:00:00.001Z', t.blob(12, 'E'), 2::bigint)
            from orbit2.docs where space_id = s and k = t.k(1)), 'row updated';
  -- duplicates inside one batch are applied in input order
  r := public.orbit2_push(s, a, jsonb_build_array(
         t.doc(t.k(1), '2026-01-01T00:00:01.000Z', t.blob(10, 'F')),
         t.doc(t.k(1), '2026-01-01T00:00:00.500Z', t.blob(10, 'G')),
         t.doc(t.k(1), '2026-01-01T00:00:01.000Z', t.blob(10, 'H')),
         t.doc(t.k(1), '2026-01-01T00:00:02.000Z', t.blob(10, 'I'))))::jsonb;
  assert r = '{"results":["ok","stale","ok","ok"],"rev":4}'::jsonb, 'batch duplicates: ' || r::text;
  assert (select blob from orbit2.docs where space_id = s and k = t.k(1)) = t.blob(10, 'I');
  -- year boundary and digit-by-digit order
  rev0 := 4;
  r := public.orbit2_push(s, a, jsonb_build_array(
         t.doc(t.k(2), '2024-12-31T23:59:59.999Z', t.blob(10)),
         t.doc(t.k(2), '2025-01-01T00:00:00.000Z', t.blob(10)),
         t.doc(t.k(2), '2024-12-31T23:59:59.999Z', t.blob(10)),
         t.doc(t.k(2), '2025-01-01T00:00:00.000Z', t.blob(10))))::jsonb;
  assert r = '{"results":["ok","ok","stale","ok"],"rev":6}'::jsonb, 'boundaries: ' || r::text;
  perform t.invariants();
  raise notice 'PASS: 5 last-writer-wins (COLLATE "C", ties, stale, .000z)';
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 6. Quotas: per-space docs/bytes and global bytes (item result "quota"; updates that do not grow are allowed)
--    6a counts blob characters only (doc_overhead_bytes = 0); 6b adds the per-doc storage charge.
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare
  s uuid := t.space(6); a text := t.auth(6);
  s2 uuid := t.space(7); a2 text := t.auth(7);
  r jsonb; tot bigint; v_bytes bigint;
begin
  perform t.reset();
  update orbit2.limits set value = 0 where name = 'doc_overhead_bytes';
  -- documents per space
  update orbit2.limits set value = 3 where name = 'space_max_docs';
  r := public.orbit2_push(s, a, jsonb_build_array(
         t.doc(t.k(1), t.ts(), t.blob(100)), t.doc(t.k(2), t.ts(), t.blob(100)),
         t.doc(t.k(3), t.ts(), t.blob(100)), t.doc(t.k(4), t.ts(), t.blob(100))))::jsonb;
  assert r = '{"results":["ok","ok","ok","quota"],"rev":3}'::jsonb, 'doc cap: ' || r::text;
  -- updates of existing keys stay allowed at the doc cap (also growing ones, while under the byte cap)
  r := public.orbit2_push(s, a, jsonb_build_array(t.doc(t.k(1), t.ts(interval '1 second'), t.blob(150))))::jsonb;
  assert r -> 'results' = '["ok"]', 'update at doc cap: ' || r::text;
  assert (select doc_count from orbit2.spaces where id = s) = 3;

  -- bytes per space: now 350 bytes stored
  assert (select bytes from orbit2.spaces where id = s) = 350;
  update orbit2.limits set value = 1000 where name = 'space_max_docs';
  update orbit2.limits set value = 400 where name = 'space_max_bytes';
  r := public.orbit2_push(s, a, jsonb_build_array(
         t.doc(t.k(5), t.ts(), t.blob(60)),                          -- 410 > 400 ⇒ quota
         t.doc(t.k(6), t.ts(), t.blob(50)),                          -- exactly 400 ⇒ ok
         t.doc(t.k(2), t.ts(interval '1 second'), t.blob(101)),      -- grows past the cap ⇒ quota
         t.doc(t.k(2), t.ts(interval '1 second'), t.blob(100)),      -- same size, newer ⇒ ok
         t.doc(t.k(3), t.ts(interval '1 second'), t.blob(20))))::jsonb;  -- shrinks ⇒ ok
  assert r -> 'results' = '["quota","ok","quota","ok","ok"]', 'byte cap: ' || r::text;
  assert (select bytes from orbit2.spaces where id = s) = 320;
  -- over the cap (cap lowered below current use): shrinking and same-size updates still work, growth does not
  update orbit2.limits set value = 100 where name = 'space_max_bytes';
  r := public.orbit2_push(s, a, jsonb_build_array(
         t.doc(t.k(1), t.ts(interval '2 seconds'), t.blob(140)),     -- shrink ⇒ ok
         t.doc(t.k(6), t.ts(interval '2 seconds'), t.blob(50)),      -- same size ⇒ ok
         t.doc(t.k(3), t.ts(interval '2 seconds'), t.blob(21)),      -- grows by 1 ⇒ quota
         t.doc(t.k(7), t.ts(), t.blob(3))))::jsonb;                  -- new ⇒ quota
  assert r -> 'results' = '["ok","ok","quota","quota"]', 'over cap: ' || r::text;
  update orbit2.limits set value = 104857600 where name = 'space_max_bytes';

  -- global bytes (counted over all spaces)
  tot := (select bytes from orbit2.totals);
  update orbit2.limits set value = tot + 100 where name = 'total_max_bytes';
  r := public.orbit2_push(s2, a2, jsonb_build_array(
         t.doc(t.k(1), t.ts(), t.blob(60)), t.doc(t.k(2), t.ts(), t.blob(60)),   -- 60 ok, 120 > 100 quota
         t.doc(t.k(3), t.ts(), t.blob(40))))::jsonb;                            -- exactly 100 ok
  assert r -> 'results' = '["ok","quota","ok"]', 'global cap: ' || r::text;
  assert (select bytes from orbit2.totals) = tot + 100;
  r := public.orbit2_push(s2, a2, jsonb_build_array(t.doc(t.k(1), t.ts(interval '1 second'), t.blob(61))))::jsonb;
  assert r -> 'results' = '["quota"]', 'global cap growth: ' || r::text;
  r := public.orbit2_push(s2, a2, jsonb_build_array(t.doc(t.k(1), t.ts(interval '1 second'), t.blob(10))))::jsonb;
  assert r -> 'results' = '["ok"]', 'global cap shrink: ' || r::text;
  assert (select bytes from orbit2.totals) = tot + 50;
  r := public.orbit2_check(s2, a2)::jsonb;
  assert r = jsonb_build_object('docs', 2, 'bytes', 50, 'rev', 3), 'check reflects quota state: ' || r::text;
  perform t.reset();
  perform t.invariants();
  raise notice 'PASS: 6a quotas (docs, space bytes, global bytes)';
end $$;

-- 6b. Storage, not blob text: every stored doc is charged doc_overhead_bytes on top of its blob, and the default caps
--     stay far below the shared free-plan database (a full database makes the WHOLE Supabase project read-only).
do $$
declare
  s uuid := t.space(81); a text := t.auth(81);
  s2 uuid := t.space(82); a2 text := t.auth(82);
  s3 uuid;
  v_ovh bigint; r jsonb; tot bigint; tdocs bigint; size0 bigint; grown bigint; charged bigint; i int;
begin
  perform t.reset();
  v_ovh := orbit2.lim('doc_overhead_bytes');
  assert v_ovh >= 300, 'a stored row costs about 265 bytes besides its blob: ' || v_ovh;
  assert orbit2.lim('space_max_docs') <= 20000, 'docs per space';
  assert orbit2.lim('space_max_bytes') <= 16 * 1048576, 'storage per space';
  assert orbit2.lim('total_max_bytes') <= 128 * 1048576, 'storage over all spaces (shared 500 MB database)';
  assert orbit2.lim('space_max_bytes') * 8 <= orbit2.lim('total_max_bytes'), 'one space is at most 1/8 of the total';

  -- per space: three 3-character docs fill a cap of 3 * (3 + overhead); a fourth tiny doc is refused
  update orbit2.limits set value = 3 * (3 + v_ovh) where name = 'space_max_bytes';
  r := public.orbit2_push(s, a, jsonb_build_array(
         t.doc(t.k(1), t.ts(), '1.A'), t.doc(t.k(2), t.ts(), '1.A'),
         t.doc(t.k(3), t.ts(), '1.A'), t.doc(t.k(4), t.ts(), '1.A')))::jsonb;
  assert r -> 'results' = '["ok","ok","ok","quota"]', 'per-space storage cap: ' || r::text;
  -- growth also counts the overhead of the stored docs: growing by one character is refused, same size is fine
  r := public.orbit2_push(s, a, jsonb_build_array(t.doc(t.k(1), t.ts(interval '1 second'), '1.AB')))::jsonb;
  assert r -> 'results' = '["quota"]', 'growth at the storage cap: ' || r::text;
  r := public.orbit2_push(s, a, jsonb_build_array(t.doc(t.k(1), t.ts(interval '1 second'), '1.B')))::jsonb;
  assert r -> 'results' = '["ok"]', 'same-size update at the storage cap: ' || r::text;
  perform t.reset();

  -- over all spaces: totals count documents too
  tot := (select bytes from orbit2.totals);
  tdocs := (select docs from orbit2.totals);
  update orbit2.limits set value = tot + tdocs * v_ovh + 2 * (3 + v_ovh) where name = 'total_max_bytes';
  r := public.orbit2_push(s2, a2, jsonb_build_array(
         t.doc(t.k(1), t.ts(), '1.A'), t.doc(t.k(2), t.ts(), '1.A'), t.doc(t.k(3), t.ts(), '1.A')))::jsonb;
  assert r -> 'results' = '["ok","ok","quota"]', 'global storage cap: ' || r::text;
  assert (select docs from orbit2.totals) = tdocs + 2, 'totals.docs follows inserts';
  -- check keeps reporting blob characters
  assert public.orbit2_check(s2, a2)::jsonb = '{"docs":2,"bytes":6,"rev":2}', 'check: blob characters';
  perform t.reset();

  -- the charge covers what small rows really take on disk (heap + primary key + (space_id, rev) index)
  s3 := t.space(83);
  size0 := pg_total_relation_size('orbit2.docs');
  for i in 0 .. 7 loop
    r := public.orbit2_push(s3, t.auth(83), (select jsonb_agg(t.doc(t.k(100000 + i * 500 + g), t.ts(), '1.A'))
                                               from generate_series(1, 500) g))::jsonb;
    assert r ->> 'rev' = ((i + 1) * 500)::text, 'bulk push: ' || left(r::text, 80);
  end loop;
  grown := pg_total_relation_size('orbit2.docs') - size0;
  charged := (select storage from orbit2.admin_spaces(1000) where space = s3);
  assert charged = 4000 * (3 + v_ovh), 'admin_spaces storage: ' || charged;
  assert charged >= grown, format('charged %s < %s bytes on disk for 4000 tiny rows', charged, grown);

  -- operator tools: the biggest space first; deleting keeps totals exact
  assert (select space from orbit2.admin_spaces(1)) = s3, 'admin_spaces orders by storage';
  tot := (select bytes from orbit2.totals);
  tdocs := (select docs from orbit2.totals);
  r := orbit2.admin_delete_space(s3)::jsonb;
  assert r = '{"deleted":true,"docs":4000,"bytes":12000}'::jsonb, 'admin_delete_space: ' || r::text;
  assert (select bytes from orbit2.totals) = tot - 12000 and (select docs from orbit2.totals) = tdocs - 4000;
  assert orbit2.admin_delete_space(s3)::jsonb = '{"deleted":false}'::jsonb, 'delete twice';
  assert t.err(format('select public.orbit2_check(%L, %L)', s3, t.auth(83))) = '28000', 'deleted space is gone';
  perform t.invariants();
  raise notice 'PASS: 6b storage quotas (row overhead, safe defaults, operator tools)';
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 7. Pull: rev order, p_limit clamp, byte cap with "more", at least one row, p_since validation, last_seen_at
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare
  s uuid := t.space(8); a text := t.auth(8); r jsonb; i int;
begin
  perform t.reset();
  r := public.orbit2_push(s, a, (select jsonb_agg(t.doc(t.k(g), t.ts(), t.blob(400)) order by g)
                                   from generate_series(1, 5) g))::jsonb;
  assert (r ->> 'rev')::int = 5;
  -- k(2) is updated later, so it moves to the end of the rev order
  r := public.orbit2_push(s, a, jsonb_build_array(t.doc(t.k(2), t.ts(interval '1 second'), t.blob(400))))::jsonb;
  assert (r ->> 'rev')::int = 6;

  r := public.orbit2_pull(s, a, 0, 500)::jsonb;
  assert (select jsonb_agg(d ->> 'k') from jsonb_array_elements(r -> 'docs') d)
         = jsonb_build_array(t.k(1), t.k(3), t.k(4), t.k(5), t.k(2)), 'rev order: ' || (r -> 'docs')::text;
  assert (select jsonb_agg((d ->> 'rev')::int) from jsonb_array_elements(r -> 'docs') d) = '[1,3,4,5,6]'::jsonb;
  assert (r ->> 'rev')::int = 6 and (r ->> 'more')::boolean = false, 'full page: rev/more';
  assert (select bool_and(d ?& array['k', 'updated_at', 'blob', 'rev'] and (select count(*) from jsonb_object_keys(d)) = 4)
            from jsonb_array_elements(r -> 'docs') d), 'doc shape {k, updated_at, blob, rev}';

  -- byte cap: 1000 bytes ⇒ 2 rows of 400 per page
  update orbit2.limits set value = 1000 where name = 'pull_max_bytes';
  r := public.orbit2_pull(s, a, 0, 500)::jsonb;
  assert jsonb_array_length(r -> 'docs') = 2 and (r ->> 'rev')::int = 3 and (r ->> 'more')::boolean, 'page 1: ' || (r - 'docs')::text;
  r := public.orbit2_pull(s, a, 3, 500)::jsonb;
  assert jsonb_array_length(r -> 'docs') = 2 and (r ->> 'rev')::int = 5 and (r ->> 'more')::boolean, 'page 2: ' || (r - 'docs')::text;
  r := public.orbit2_pull(s, a, 5, 500)::jsonb;
  assert jsonb_array_length(r -> 'docs') = 1 and (r ->> 'rev')::int = 6 and not (r ->> 'more')::boolean, 'page 3';
  r := public.orbit2_pull(s, a, 6, 500)::jsonb;
  assert r = '{"docs":[],"rev":6,"more":false}'::jsonb, 'empty page keeps p_since: ' || r::text;
  r := public.orbit2_pull(s, a, 1000, 500)::jsonb;
  assert r = '{"docs":[],"rev":1000,"more":false}'::jsonb, 'since beyond rev: ' || r::text;
  -- a single row larger than the cap is still returned
  update orbit2.limits set value = 100 where name = 'pull_max_bytes';
  r := public.orbit2_pull(s, a, 0, 500)::jsonb;
  assert jsonb_array_length(r -> 'docs') = 1 and (r ->> 'rev')::int = 1 and (r ->> 'more')::boolean, 'at least one row';
  perform t.reset();

  -- p_limit clamp 1..500 (500 = pull_max_rows)
  r := public.orbit2_pull(s, a, 0, 2)::jsonb;
  assert jsonb_array_length(r -> 'docs') = 2 and (r ->> 'more')::boolean, 'p_limit 2';
  r := public.orbit2_pull(s, a, 0, 0)::jsonb;
  assert jsonb_array_length(r -> 'docs') = 1 and (r ->> 'more')::boolean, 'p_limit 0 ⇒ 1';
  r := public.orbit2_pull(s, a, 0, -7)::jsonb;
  assert jsonb_array_length(r -> 'docs') = 1, 'p_limit negative ⇒ 1';
  r := public.orbit2_pull(s, a, 0, null)::jsonb;
  assert jsonb_array_length(r -> 'docs') = 5, 'p_limit null ⇒ default';
  r := public.orbit2_pull(s, a, 0)::jsonb;
  assert jsonb_array_length(r -> 'docs') = 5, 'p_limit omitted ⇒ default';
  update orbit2.limits set value = 3 where name = 'pull_max_rows';
  r := public.orbit2_pull(s, a, 0, 100000)::jsonb;
  assert jsonb_array_length(r -> 'docs') = 3 and (r ->> 'more')::boolean, 'upper clamp';
  perform t.reset();

  -- p_since validation
  assert t.err(format('select public.orbit2_pull(%L, %L, -1, 10)', s, a)) = '22023', 'negative since';
  assert t.err(format('select public.orbit2_pull(%L, %L, null, 10)', s, a)) = '22023', 'null since';

  -- last_seen_at: push always updates it, pull updates it when older than an hour
  update orbit2.spaces set last_seen_at = now() - interval '2 hours' where id = s;
  perform public.orbit2_pull(s, a, 0, 1);
  assert (select last_seen_at from orbit2.spaces where id = s) = now(), 'pull updates last_seen_at';
  update orbit2.spaces set last_seen_at = now() - interval '2 hours' where id = s;
  perform public.orbit2_push(s, a, '[]');
  assert (select last_seen_at from orbit2.spaces where id = s) = now(), 'push updates last_seen_at';
  update orbit2.spaces set last_seen_at = now() - interval '2 hours' where id = s;
  perform public.orbit2_check(s, a);
  assert (select last_seen_at from orbit2.spaces where id = s) = now() - interval '2 hours', 'check does not';
  perform t.invariants();
  raise notice 'PASS: 7 pull paging, byte cap, more, clamp';
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 8. Per-space rev order under two concurrent pushes: two real sessions through dblink.
--    Session A pushes inside an open transaction (holds the space row lock). Session B pushes to the same space
--    asynchronously and must WAIT on that lock (checked in pg_stat_activity). A pull meanwhile sees nothing of A.
--    After A commits, B continues with revs strictly after A's: commit order == rev order.
-- ---------------------------------------------------------------------------------------------------------------
select t.put('cc_space', t.space(9)::text);
select t.put('cc_other', t.space(10)::text);
select t.put('cc_conn', format('dbname=%s host=%s port=%s user=%s', current_database(),
                               split_part(current_setting('unix_socket_directories'), ',', 1),
                               current_setting('port'), current_user));
do $$
declare
  s uuid := t.get('cc_space')::uuid; a text := t.auth(9);
  conn text := t.get('cc_conn');
  ra jsonb; rb jsonb; r jsonb; pid_b int; waited boolean := false; i int;
begin
  perform t.reset();
  perform dblink_connect('cc_a', conn);
  perform dblink_connect('cc_b', conn);
  select p into pid_b from dblink('cc_b', 'select pg_backend_pid()') as x(p int);

  perform dblink_exec('cc_a', 'begin');
  select x.r::jsonb into ra from dblink('cc_a', format('select public.orbit2_push(%L, %L, %L)::text', s, a,
          jsonb_build_array(t.doc(t.k(1), t.ts(), t.blob(10, 'A')), t.doc(t.k(2), t.ts(), t.blob(10, 'A'))))) as x(r text);
  assert ra = '{"results":["ok","ok"],"rev":2}'::jsonb, 'A: ' || ra::text;

  perform dblink_send_query('cc_b', format('select public.orbit2_push(%L, %L, %L)::text', s, a,
          jsonb_build_array(t.doc(t.k(3), t.ts(), t.blob(10, 'B')), t.doc(t.k(1), t.ts(interval '1 second'), t.blob(10, 'B')))));
  for i in 1 .. 50 loop
    perform pg_sleep(0.05);
    if exists (select 1 from pg_stat_activity where pid = pid_b and wait_event_type = 'Lock') then
      waited := true;
      exit;
    end if;
  end loop;
  assert waited, 'session B must wait for the space row lock held by A';
  assert dblink_is_busy('cc_b') = 1, 'B is still running';

  -- a third session (this one) pulls while A is uncommitted: it sees nothing and its cursor stays at 0
  r := public.orbit2_pull(s, a, 0, 500)::jsonb;
  assert r = '{"docs":[],"rev":0,"more":false}'::jsonb, 'pull during uncommitted push: ' || r::text;

  perform dblink_exec('cc_a', 'commit');
  select x.r::jsonb into rb from dblink_get_result('cc_b') as x(r text);
  perform * from dblink_get_result('cc_b') as x(r text);           -- drain the final empty result
  assert rb = '{"results":["ok","ok"],"rev":4}'::jsonb, 'B continues after A: ' || rb::text;

  r := public.orbit2_pull(s, a, 0, 500)::jsonb;
  assert (select jsonb_agg(jsonb_build_array(d ->> 'k', (d ->> 'rev')::int, right(d ->> 'blob', 1)))
            from jsonb_array_elements(r -> 'docs') d)
         = jsonb_build_array(jsonb_build_array(t.k(2), 2, 'A'), jsonb_build_array(t.k(3), 3, 'B'),
                             jsonb_build_array(t.k(1), 4, 'B')), 'revs follow commit order: ' || (r -> 'docs')::text;
  assert (r ->> 'rev')::int = 4;

  -- the same with B pushing to ANOTHER space: B never waits on A's space row (only, briefly, on the totals
  -- row at A's commit when bytes changed). Here A's push does not change bytes (tie ⇒ no-op), so B runs through.
  perform dblink_exec('cc_a', 'begin');
  perform x.r from dblink('cc_a', format('select public.orbit2_push(%L, %L, %L)::text', s, a,
          jsonb_build_array(t.doc(t.k(3), t.ts(), t.blob(10, 'B'))))) as x(r text);
  select x.r::jsonb into rb from dblink('cc_b', format('select public.orbit2_push(%L, %L, ''[]'')::text',
          t.get('cc_other'), t.auth(10))) as x(r text);
  assert rb = '{"results":[],"rev":0}'::jsonb, 'other space is not blocked: ' || rb::text;
  perform dblink_exec('cc_a', 'commit');

  perform dblink_disconnect('cc_a');
  perform dblink_disconnect('cc_b');
  raise notice 'PASS: 8 concurrent pushes (dblink: B waited on A''s row lock, revs 1-2 A, 3-4 B)';
end $$;
select t.invariants();

-- ---------------------------------------------------------------------------------------------------------------
-- 9. Global rate limits (create_space 30/h, pair_open 60/h, peek+join 300/10 min) and the active-pairing cap
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare s uuid; a text := t.auth(11); r jsonb; i int; n0 int;
begin
  perform t.reset();
  -- create_space: 30 per hour, all callers together
  for i in 1 .. 30 loop
    perform public.orbit2_create_space(t.auth(1000 + i));
  end loop;
  assert t.err(format('select public.orbit2_create_space(%L)', t.auth(1100))) = 'OR429', '31st create_space';
  assert (select n from orbit2.counters where bucket = 'create_space') = 30, 'rejected call does not count';
  -- malformed input is rejected before the counter
  assert t.err('select public.orbit2_create_space(''x'')') = '22023';
  -- the next window starts fresh
  update orbit2.counters set window_start = window_start - interval '1 hour' where bucket = 'create_space';
  s := (public.orbit2_create_space(a)::jsonb ->> 'space')::uuid;
  assert s is not null, 'new window allows create_space';

  -- pair_open: 60 per hour
  for i in 1 .. 60 loop
    r := public.orbit2_pair_open(s, a, t.nonce(i), t.msg(i))::jsonb;
  end loop;
  assert t.err(format('select public.orbit2_pair_open(%L, %L, %L, %L)', s, a, t.nonce(61), t.msg(61))) = 'OR429',
    '61st pair_open';
  assert (select count(*) from orbit2.pairings where space_id = s and state = 'open') = 1, 'one open row per space';
  assert (select count(*) from orbit2.pairings where space_id = s and state = 'superseded') = 59;
  -- auth failures do not consume the budget (the auth check comes first)
  assert t.err(format('select public.orbit2_pair_open(%L, %L, %L, %L)', s, t.auth(12), t.nonce(1), t.msg(1))) = '28000';

  -- pair_peek + pair_join: 300 per 10 minutes, shared
  for i in 1 .. 150 loop
    r := public.orbit2_pair_peek('ZZZ')::jsonb;
    assert r = '{"state":"gone"}'::jsonb or r ->> 'state' = 'open';
    r := public.orbit2_pair_join('ZZZ', t.nonce(i), t.msg(i), t.tag(i))::jsonb;
  end loop;
  assert t.err('select public.orbit2_pair_peek(''ZZZ'')') = 'OR429', '301st peek';
  assert t.err(format('select public.orbit2_pair_join(''ZZZ'', %L, %L, %L)', t.nonce(1), t.msg(1), t.tag(1))) = 'OR429',
    '301st join';
  assert t.err('select public.orbit2_pair_peek(''ZZ'')') = '22023', 'malformed input still 22023 (before the counter)';
  assert (select n from orbit2.counters where bucket = 'pair_lookup') = 300;
  -- poll/fetch/deliver/reject/close are not rate limited
  assert t.err('select public.orbit2_pair_fetch(''ZZZ'', ''' || t.msg(1) || ''')') is null, 'fetch not limited';
  update orbit2.counters set window_start = window_start - interval '10 minutes' where bucket = 'pair_lookup';
  assert t.err('select public.orbit2_pair_peek(''ZZZ'')') is null, 'next 10-minute window';

  -- counters older than a day are purged
  insert into orbit2.counters values ('create_space', now() - interval '2 days', 5);
  perform public.orbit2_pair_peek('ZZZ');
  assert not exists (select 1 from orbit2.counters where window_start < now() - interval '1 day'), 'old counters purged';
  raise notice 'PASS: 9a global rate limits';
end $$;

do $$
declare s1 uuid; s2 uuid; s3 uuid; s4 uuid; r jsonb; l1 text;
begin
  perform t.reset();
  s1 := t.space(21); s2 := t.space(22); s3 := t.space(23); s4 := t.space(24);
  delete from orbit2.pairings where true;
  update orbit2.limits set value = 3 where name = 'active_pairings';
  l1 := public.orbit2_pair_open(s1, t.auth(21), t.nonce(1), t.msg(1))::jsonb ->> 'lookup';
  perform public.orbit2_pair_open(s2, t.auth(22), t.nonce(2), t.msg(2));
  perform public.orbit2_pair_open(s3, t.auth(23), t.nonce(3), t.msg(3));
  assert t.err(format('select public.orbit2_pair_open(%L, %L, %L, %L)', s4, t.auth(24), t.nonce(4), t.msg(4))) = 'OR429',
    '4th active pairing';
  -- re-opening on a space that already has an active row supersedes it first, so it fits
  assert t.err(format('select public.orbit2_pair_open(%L, %L, %L, %L)', s1, t.auth(21), t.nonce(5), t.msg(5))) is null,
    're-open on the same space';
  assert (public.orbit2_pair_poll(s1, t.auth(21), l1)::jsonb ->> 'state') = 'superseded';
  -- joined and delivered rows count as active; closed/fetched/rejected/superseded/expired do not
  update orbit2.pairings set state = 'joined', msg_b = t.msg(9), tag_b = t.tag(9) where space_id = s2;
  assert t.err(format('select public.orbit2_pair_open(%L, %L, %L, %L)', s4, t.auth(24), t.nonce(4), t.msg(4))) = 'OR429';
  update orbit2.pairings set expires_at = now() where space_id = s2;                -- expired ⇒ not active
  assert t.err(format('select public.orbit2_pair_open(%L, %L, %L, %L)', s4, t.auth(24), t.nonce(4), t.msg(4))) is null,
    'expired rows free a slot';
  perform t.reset();

  -- lookup space exhausted (all 32 768 lookups taken) ⇒ OR429 after 50 tries
  delete from orbit2.pairings where true;
  insert into orbit2.pairings (lookup, space_id, nonce, msg_a, state, expires_at)
  select x.c || y.c || z.c, s4, t.nonce(1), t.msg(1), 'closed', now() + interval '10 minutes'
    from regexp_split_to_table('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', '') x(c),
         regexp_split_to_table('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', '') y(c),
         regexp_split_to_table('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', '') z(c);
  assert (select count(*) from orbit2.pairings) = 32768;
  assert t.err(format('select public.orbit2_pair_open(%L, %L, %L, %L)', s1, t.auth(21), t.nonce(6), t.msg(6))) = 'OR429',
    'no free lookup';
  delete from orbit2.pairings where true;
  raise notice 'PASS: 9b active-pairing cap and lookup exhaustion';
end $$;

-- 9c. Lookups that find nothing use the global bucket; lookups that find a row use only that row's own budget. So an
--     anonymous flood of misses never locks out a device that has the right code.
do $$
declare s uuid; a text := t.auth(84); l text; miss text; r jsonb; i int;
begin
  perform t.reset();
  delete from orbit2.pairings where true;
  s := t.space(84);
  l := public.orbit2_pair_open(s, a, t.nonce(1), t.msg(1))::jsonb ->> 'lookup';
  miss := case when l = 'ZZZ' then 'YYY' else 'ZZZ' end;
  for i in 1 .. 300 loop
    perform public.orbit2_pair_peek(miss);
  end loop;
  assert t.err(format('select public.orbit2_pair_peek(%L)', miss)) = 'OR429', 'misses: global bucket full';
  assert t.err(format('select public.orbit2_pair_join(%L, %L, %L, %L)', miss, t.nonce(1), t.msg(2), t.tag(2))) = 'OR429',
    'join miss: global bucket';
  -- the right code still works
  r := public.orbit2_pair_peek(l)::jsonb;
  assert r ->> 'state' = 'open', 'peek hit with a full global bucket: ' || r::text;
  r := public.orbit2_pair_join(l, t.nonce(1), t.msg(2), t.tag(2))::jsonb;
  assert r ->> 'state' = 'joined', 'join hit with a full global bucket: ' || r::text;
  r := public.orbit2_pair_join(l, t.nonce(1), t.msg(2), t.tag(2))::jsonb;
  assert r ->> 'state' = 'joined', 'idempotent join retry: ' || r::text;
  assert (select tries from orbit2.pairings where lookup = l) = 3, 'hits count on the row';
  assert (select n from orbit2.counters where bucket = 'pair_lookup') = 300, 'hits never touch the global bucket';
  -- a wrong nonce, or a peek of a row that is no longer open, is a miss
  assert t.err(format('select public.orbit2_pair_join(%L, %L, %L, %L)', l, t.nonce(9), t.msg(3), t.tag(3))) = 'OR429',
    'wrong nonce is a miss';
  assert t.err(format('select public.orbit2_pair_peek(%L)', l)) = 'OR429', 'peek of a joined row is a miss';
  -- hits on one row are capped
  update orbit2.limits set value = 5 where name = 'pair_tries_per_lookup';
  perform public.orbit2_pair_join(l, t.nonce(1), t.msg(2), t.tag(2));
  perform public.orbit2_pair_join(l, t.nonce(1), t.msg(2), t.tag(2));
  assert t.err(format('select public.orbit2_pair_join(%L, %L, %L, %L)', l, t.nonce(1), t.msg(2), t.tag(2))) = 'OR429',
    'per-lookup cap';
  assert (select tries from orbit2.pairings where lookup = l) = 5, 'a refused call rolls back its own try';
  assert (select state from orbit2.pairings where lookup = l) = 'joined';
  -- a fresh code (new row) has its own budget
  l := public.orbit2_pair_open(s, a, t.nonce(2), t.msg(4))::jsonb ->> 'lookup';
  assert public.orbit2_pair_peek(l)::jsonb ->> 'state' = 'open', 'new row, new budget';
  perform t.reset();
  delete from orbit2.pairings where true;
  raise notice 'PASS: 9c lookup misses vs hits';
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 10. Relay state machine: happy path with idempotent retries, wrong nonce / msg_b / box, cross-space attempts
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare
  sa uuid; aa text := t.auth(31);           -- A's space
  sb uuid; ab text := t.auth(32);           -- a second, unrelated space
  n text := t.nonce(31); ya text := t.msg(31); yb text := t.msg(32); tag text := t.tag(32);
  v_box text := '1.' || repeat('Q', 230);
  l text; r jsonb; before record;
begin
  perform t.reset();
  sa := t.space(31); sb := t.space(32);
  r := public.orbit2_pair_open(sa, aa, n, ya)::jsonb;
  l := r ->> 'lookup';
  assert l ~ '^[A-HJ-NP-Z2-9]{3}$' and r = jsonb_build_object('lookup', l, 'expires_in', 600), 'open: ' || r::text;
  assert (select (state, expires_at, created_at) = ('open', now() + interval '10 minutes', now())
            from orbit2.pairings where lookup = l), 'open row';

  r := public.orbit2_pair_poll(sa, aa, l)::jsonb;
  assert r = '{"state":"open","expires_in":600}'::jsonb, 'poll open: ' || r::text;
  r := public.orbit2_pair_peek(l)::jsonb;
  assert r = jsonb_build_object('state', 'open', 'nonce', n, 'msg_a', ya, 'expires_in', 600), 'peek: ' || r::text;
  assert public.orbit2_pair_peek(l)::jsonb = r, 'peek consumes nothing';

  -- cross-space attempts before join: invisible, change nothing
  assert public.orbit2_pair_poll(sb, ab, l)::jsonb = '{"state":"gone"}', 'B poll';
  assert public.orbit2_pair_close(sb, ab, l)::jsonb = '{"state":"gone"}', 'B close';
  assert (select state from orbit2.pairings where lookup = l) = 'open';

  -- join with a wrong nonce ⇒ gone, nothing stored
  r := public.orbit2_pair_join(l, t.nonce(99), yb, tag)::jsonb;
  assert r = '{"state":"gone"}', 'wrong nonce: ' || r::text;
  assert (select (state, msg_b) is not distinct from ('open', null::text) from orbit2.pairings where lookup = l);
  -- join
  r := public.orbit2_pair_join(l, n, yb, tag)::jsonb;
  assert r = '{"state":"joined","expires_in":600}'::jsonb, 'join: ' || r::text;
  -- idempotent retry; different msg_b or tag ⇒ gone
  assert public.orbit2_pair_join(l, n, yb, tag)::jsonb = r, 'join retry';
  assert public.orbit2_pair_join(l, n, t.msg(33), tag)::jsonb = '{"state":"gone"}', 'second joiner';
  assert public.orbit2_pair_join(l, n, yb, t.tag(33))::jsonb = '{"state":"gone"}', 'same Yb other tag';
  assert public.orbit2_pair_peek(l)::jsonb = '{"state":"gone"}', 'peek after join';

  r := public.orbit2_pair_poll(sa, aa, l)::jsonb;
  assert r = jsonb_build_object('state', 'joined', 'msg_b', yb, 'tag_b', tag, 'expires_in', 600), 'poll joined: ' || r::text;
  assert public.orbit2_pair_poll(sb, ab, l)::jsonb = '{"state":"gone"}', 'B cannot read msg_b';
  assert public.orbit2_pair_fetch(l, yb)::jsonb = '{"state":"joined","expires_in":600}', 'fetch before deliver';
  assert public.orbit2_pair_fetch(l, t.msg(33))::jsonb = '{"state":"gone"}', 'fetch wrong msg_b';

  -- cross-space deliver / reject / close on a joined row
  assert public.orbit2_pair_deliver(sb, ab, l, yb, v_box)::jsonb = '{"state":"gone"}', 'B deliver';
  assert public.orbit2_pair_reject(sb, ab, l, yb)::jsonb = '{"state":"gone"}', 'B reject';
  assert public.orbit2_pair_close(sb, ab, l)::jsonb = '{"state":"gone"}', 'B close joined';
  assert (select (state, box) is not distinct from ('joined', null::text) from orbit2.pairings where lookup = l),
    'cross-space calls changed nothing';

  -- deliver: wrong msg_b ⇒ gone; right ⇒ delivered; retry same ⇒ delivered; other box ⇒ gone
  assert public.orbit2_pair_deliver(sa, aa, l, t.msg(33), v_box)::jsonb = '{"state":"gone"}', 'deliver wrong msg_b';
  r := public.orbit2_pair_deliver(sa, aa, l, yb, v_box)::jsonb;
  assert r = '{"state":"delivered","expires_in":600}'::jsonb, 'deliver: ' || r::text;
  assert public.orbit2_pair_deliver(sa, aa, l, yb, v_box)::jsonb = r, 'deliver retry';
  assert public.orbit2_pair_deliver(sa, aa, l, yb, '1.OTHER')::jsonb = '{"state":"gone"}', 'deliver other box';
  assert public.orbit2_pair_reject(sa, aa, l, yb)::jsonb = '{"state":"gone"}', 'reject after deliver';
  assert public.orbit2_pair_poll(sa, aa, l)::jsonb = '{"state":"delivered","expires_in":600}', 'poll delivered';
  assert public.orbit2_pair_join(l, n, yb, tag)::jsonb = '{"state":"delivered","expires_in":600}', 'join retry ⇒ delivered';

  -- fetch: repeatable, never deletes; wrong msg_b ⇒ gone
  r := public.orbit2_pair_fetch(l, yb)::jsonb;
  assert r = jsonb_build_object('state', 'fetched', 'box', v_box, 'expires_in', 600), 'fetch: ' || r::text;
  assert public.orbit2_pair_fetch(l, yb)::jsonb = r, 'fetch retry';
  assert public.orbit2_pair_fetch(l, t.msg(33))::jsonb = '{"state":"gone"}', 'fetch wrong msg_b after delivery';
  assert public.orbit2_pair_poll(sa, aa, l)::jsonb = '{"state":"fetched","expires_in":600}', 'A sees fetched';
  assert public.orbit2_pair_deliver(sa, aa, l, yb, v_box)::jsonb = '{"state":"fetched","expires_in":600}', 'deliver retry after fetch';
  assert public.orbit2_pair_join(l, n, yb, tag)::jsonb = '{"state":"fetched","expires_in":600}', 'join retry after fetch';
  -- close after fetched keeps the row (B may still retry its fetch)
  assert public.orbit2_pair_close(sa, aa, l)::jsonb = '{"state":"fetched","expires_in":600}', 'close after fetched';
  assert public.orbit2_pair_fetch(l, yb)::jsonb = r, 'fetch still works after close';
  assert public.orbit2_pair_poll(sb, ab, l)::jsonb = '{"state":"gone"}';
  raise notice 'PASS: 10 relay happy path, idempotency, cross-space';
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 11. Relay: reject, supersede, close, expiry, extension, purge, malformed input
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare
  sa uuid; aa text := t.auth(41); sb uuid; ab text := t.auth(42);
  n text := t.nonce(41); ya text := t.msg(41); yb text := t.msg(42); tag text := t.tag(42); v_box text := '1.BOX';
  l text; l2 text; r jsonb;
begin
  perform t.reset();
  sa := t.space(41); sb := t.space(42);

  -- reject
  l := public.orbit2_pair_open(sa, aa, n, ya)::jsonb ->> 'lookup';
  perform public.orbit2_pair_join(l, n, yb, tag);
  assert public.orbit2_pair_reject(sa, aa, l, t.msg(43))::jsonb = '{"state":"gone"}', 'reject wrong msg_b';
  assert public.orbit2_pair_reject(sb, ab, l, yb)::jsonb = '{"state":"gone"}', 'reject by other space';
  r := public.orbit2_pair_reject(sa, aa, l, yb)::jsonb;
  assert r = '{"state":"rejected","expires_in":600}'::jsonb, 'reject: ' || r::text;
  assert public.orbit2_pair_reject(sa, aa, l, yb)::jsonb = r, 'reject retry';
  assert public.orbit2_pair_fetch(l, yb)::jsonb = r, 'B learns rejected';
  assert public.orbit2_pair_join(l, n, yb, tag)::jsonb = r, 'join retry ⇒ rejected';
  assert public.orbit2_pair_deliver(sa, aa, l, yb, v_box)::jsonb = '{"state":"gone"}', 'deliver after reject';
  assert public.orbit2_pair_poll(sa, aa, l)::jsonb = r, 'poll rejected';
  assert public.orbit2_pair_close(sa, aa, l)::jsonb = r, 'close keeps rejected';
  assert public.orbit2_pair_peek(l)::jsonb = '{"state":"gone"}';
  assert public.orbit2_pair_reject(sa, aa, 'ZZZ', yb)::jsonb = '{"state":"gone"}', 'reject unknown lookup';

  -- supersede (open, joined and delivered rows of the same space)
  l := public.orbit2_pair_open(sa, aa, n, ya)::jsonb ->> 'lookup';
  l2 := public.orbit2_pair_open(sa, aa, t.nonce(44), ya)::jsonb ->> 'lookup';
  assert l <> l2;
  assert public.orbit2_pair_poll(sa, aa, l)::jsonb = '{"state":"superseded","expires_in":600}', 'superseded';
  assert public.orbit2_pair_poll(sa, aa, l2)::jsonb ->> 'state' = 'open';
  assert public.orbit2_pair_peek(l)::jsonb = '{"state":"gone"}', 'peek superseded';
  assert public.orbit2_pair_join(l, n, yb, tag)::jsonb = '{"state":"gone"}', 'join superseded';
  assert public.orbit2_pair_close(sa, aa, l)::jsonb = '{"state":"superseded","expires_in":600}', 'close superseded';
  perform public.orbit2_pair_join(l2, t.nonce(44), yb, tag);
  perform public.orbit2_pair_deliver(sa, aa, l2, yb, v_box);
  l := public.orbit2_pair_open(sa, aa, t.nonce(45), ya)::jsonb ->> 'lookup';
  assert public.orbit2_pair_poll(sa, aa, l2)::jsonb ->> 'state' = 'superseded', 'delivered row superseded';
  assert public.orbit2_pair_fetch(l2, yb)::jsonb = '{"state":"gone"}', 'fetch of a superseded delivery';
  -- another space opening does not supersede this one
  perform public.orbit2_pair_open(sb, ab, t.nonce(46), t.msg(46));
  assert public.orbit2_pair_poll(sa, aa, l)::jsonb ->> 'state' = 'open', 'other space does not supersede';

  -- close: open ⇒ closed, idempotent; joined ⇒ closed (B gets gone)
  assert public.orbit2_pair_close(sa, aa, l)::jsonb = '{"state":"closed","expires_in":600}', 'close open';
  assert public.orbit2_pair_close(sa, aa, l)::jsonb = '{"state":"closed","expires_in":600}', 'close retry';
  assert public.orbit2_pair_peek(l)::jsonb = '{"state":"gone"}';
  assert public.orbit2_pair_join(l, t.nonce(45), yb, tag)::jsonb = '{"state":"gone"}';
  l := public.orbit2_pair_open(sa, aa, n, ya)::jsonb ->> 'lookup';
  perform public.orbit2_pair_join(l, n, yb, tag);
  assert public.orbit2_pair_close(sa, aa, l)::jsonb ->> 'state' = 'closed', 'close joined';
  assert public.orbit2_pair_fetch(l, yb)::jsonb = '{"state":"gone"}', 'B sees gone after close';
  assert public.orbit2_pair_join(l, n, yb, tag)::jsonb = '{"state":"gone"}', 'join retry after close';
  assert public.orbit2_pair_close(sa, aa, 'ZZZ')::jsonb = '{"state":"gone"}', 'close unknown lookup';

  -- expiry: expires_at <= now() is gone everywhere
  l := public.orbit2_pair_open(sa, aa, n, ya)::jsonb ->> 'lookup';
  update orbit2.pairings set expires_at = now() where lookup = l;           -- exactly now ⇒ expired
  assert public.orbit2_pair_poll(sa, aa, l)::jsonb = '{"state":"gone"}', 'poll expired';
  assert public.orbit2_pair_peek(l)::jsonb = '{"state":"gone"}', 'peek expired';
  assert public.orbit2_pair_join(l, n, yb, tag)::jsonb = '{"state":"gone"}', 'join expired';
  update orbit2.pairings set expires_at = now() + interval '1 second' where lookup = l;
  assert public.orbit2_pair_join(l, n, yb, tag)::jsonb ->> 'state' = 'joined', 'join just before expiry';
  update orbit2.pairings set expires_at = now() - interval '1 second' where lookup = l;
  assert public.orbit2_pair_join(l, n, yb, tag)::jsonb = '{"state":"gone"}', 'join retry expired';
  assert public.orbit2_pair_deliver(sa, aa, l, yb, v_box)::jsonb = '{"state":"gone"}', 'deliver expired';
  assert public.orbit2_pair_reject(sa, aa, l, yb)::jsonb = '{"state":"gone"}', 'reject expired';
  assert public.orbit2_pair_close(sa, aa, l)::jsonb = '{"state":"gone"}', 'close expired';
  update orbit2.pairings set expires_at = now() + interval '1 second', state = 'delivered', box = v_box where lookup = l;
  assert public.orbit2_pair_fetch(l, yb)::jsonb ->> 'state' = 'fetched';
  update orbit2.pairings set expires_at = now() - interval '1 second' where lookup = l;
  assert public.orbit2_pair_fetch(l, yb)::jsonb = '{"state":"gone"}', 'fetch expired';
  assert public.orbit2_pair_poll(sa, aa, l)::jsonb = '{"state":"gone"}', 'poll expired fetched';

  -- expires_in counts down from the server clock (ceil, never negative)
  update orbit2.pairings set expires_at = now() + interval '90.2 seconds', state = 'open', msg_b = null, tag_b = null,
         box = null where lookup = l;
  assert public.orbit2_pair_poll(sa, aa, l)::jsonb = '{"state":"open","expires_in":91}', 'ceil';
  assert orbit2.secs_left(now() - interval '5 seconds') = 0, 'never negative';

  -- join and deliver extend to greatest(expires_at, now() + 3 min), capped at created_at + 15 min
  update orbit2.pairings set created_at = now() - interval '9 minutes', expires_at = now() + interval '30 seconds'
   where lookup = l;
  assert public.orbit2_pair_join(l, n, yb, tag)::jsonb = '{"state":"joined","expires_in":180}', 'join extends to +3 min';
  update orbit2.pairings set created_at = now() - interval '14 minutes', expires_at = now() + interval '10 seconds'
   where lookup = l;
  assert public.orbit2_pair_deliver(sa, aa, l, yb, v_box)::jsonb = '{"state":"delivered","expires_in":60}',
    'deliver extension capped at created_at + 15 min';
  update orbit2.pairings set state = 'joined', box = null, created_at = now() - interval '1 minute',
         expires_at = now() + interval '9 minutes' where lookup = l;
  assert public.orbit2_pair_deliver(sa, aa, l, yb, v_box)::jsonb = '{"state":"delivered","expires_in":540}',
    'no extension when more time is left';
  update orbit2.pairings set state = 'open', msg_b = null, tag_b = null, box = null,
         created_at = now() - interval '14 minutes 50 seconds', expires_at = now() + interval '5 seconds' where lookup = l;
  assert public.orbit2_pair_join(l, n, yb, tag)::jsonb = '{"state":"joined","expires_in":10}', 'join cap';

  -- purge: rows that expired more than 5 minutes ago go on pair_peek and pair_open
  update orbit2.pairings set expires_at = now() - interval '6 minutes' where lookup = l;
  update orbit2.pairings set expires_at = now() - interval '4 minutes' where lookup = l2;
  perform public.orbit2_pair_peek('ZZZ');
  assert not exists (select 1 from orbit2.pairings where lookup = l), 'purged by peek';
  assert exists (select 1 from orbit2.pairings where lookup = l2), 'expired < 5 min ago is kept';
  update orbit2.pairings set expires_at = now() - interval '5 minutes 1 second' where lookup = l2;
  perform public.orbit2_pair_open(sb, ab, t.nonce(47), t.msg(47));
  assert not exists (select 1 from orbit2.pairings where lookup = l2), 'purged by open';
  raise notice 'PASS: 11a reject, supersede, close, expiry, extension, purge';
end $$;

do $$
declare
  sa uuid; aa text := t.auth(41);
  bad_lookups text[] := array['ABI', 'AB0', 'AO2', '1AB', 'abc', 'AB', 'ABCD', 'AB ', '', null];
  ok_n text := t.nonce(1); ok_m text := t.msg(1); ok_t text := t.tag(1);
  bad_n text[] := array[left(t.nonce(1), 21), t.nonce(1) || 'A', left(t.nonce(1), 21) || '+', left(t.nonce(1), 21) || '=', null];
  bad_m text[] := array[left(t.msg(1), 42), t.msg(1) || 'A', left(t.msg(1), 42) || '/', null];
  bad_t text[] := array[left(t.tag(1), 85), t.tag(1) || 'A', left(t.tag(1), 85) || '=', null];
  bad_box text[] := array['2.AAAA', '1.', '1.AA==', 'AAAA', '1.' || repeat('A', 511), null];
  x text;
begin
  perform t.reset();
  sa := (select id from orbit2.spaces where secret_hash = sha256(convert_to(aa, 'UTF8')));
  foreach x in array bad_lookups loop
    assert t.err(format('select public.orbit2_pair_peek(%L)', x)) = '22023', format('peek %L', x);
    assert t.err(format('select public.orbit2_pair_join(%L, %L, %L, %L)', x, ok_n, ok_m, ok_t)) = '22023', format('join %L', x);
    assert t.err(format('select public.orbit2_pair_fetch(%L, %L)', x, ok_m)) = '22023', format('fetch %L', x);
    assert t.err(format('select public.orbit2_pair_poll(%L, %L, %L)', sa, aa, x)) = '22023', format('poll %L', x);
    assert t.err(format('select public.orbit2_pair_close(%L, %L, %L)', sa, aa, x)) = '22023', format('close %L', x);
    assert t.err(format('select public.orbit2_pair_reject(%L, %L, %L, %L)', sa, aa, x, ok_m)) = '22023', format('reject %L', x);
    assert t.err(format('select public.orbit2_pair_deliver(%L, %L, %L, %L, ''1.AAAA'')', sa, aa, x, ok_m)) = '22023',
      format('deliver %L', x);
  end loop;
  foreach x in array bad_n loop
    assert t.err(format('select public.orbit2_pair_open(%L, %L, %L, %L)', sa, aa, x, ok_m)) = '22023', format('open nonce %L', x);
    assert t.err(format('select public.orbit2_pair_join(''ABC'', %L, %L, %L)', x, ok_m, ok_t)) = '22023', format('join nonce %L', x);
  end loop;
  foreach x in array bad_m loop
    assert t.err(format('select public.orbit2_pair_open(%L, %L, %L, %L)', sa, aa, ok_n, x)) = '22023', format('open msg_a %L', x);
    assert t.err(format('select public.orbit2_pair_join(''ABC'', %L, %L, %L)', ok_n, x, ok_t)) = '22023', format('join msg_b %L', x);
    assert t.err(format('select public.orbit2_pair_fetch(''ABC'', %L)', x)) = '22023', format('fetch msg_b %L', x);
    assert t.err(format('select public.orbit2_pair_reject(%L, %L, ''ABC'', %L)', sa, aa, x)) = '22023', format('reject msg_b %L', x);
    assert t.err(format('select public.orbit2_pair_deliver(%L, %L, ''ABC'', %L, ''1.AAAA'')', sa, aa, x)) = '22023',
      format('deliver msg_b %L', x);
  end loop;
  foreach x in array bad_t loop
    assert t.err(format('select public.orbit2_pair_join(''ABC'', %L, %L, %L)', ok_n, ok_m, x)) = '22023', format('join tag %L', x);
  end loop;
  foreach x in array bad_box loop
    assert t.err(format('select public.orbit2_pair_deliver(%L, %L, ''ABC'', %L, %L)', sa, aa, ok_m, x)) = '22023',
      format('deliver box %L', left(x, 20));
  end loop;
  -- boundary values that ARE accepted
  assert t.err(format('select public.orbit2_pair_deliver(%L, %L, ''ABC'', %L, %L)', sa, aa, ok_m, '1.' || repeat('A', 510))) is null,
    'box of exactly 512 chars';
  assert t.err('select public.orbit2_pair_peek(''HJN'')') is null and t.err('select public.orbit2_pair_peek(''Z29'')') is null;
  assert (select count(*) from orbit2.counters where bucket = 'pair_lookup') <= 1
     and coalesce((select n from orbit2.counters where bucket = 'pair_lookup'), 0) = 2, 'malformed calls do not count';
  raise notice 'PASS: 11b malformed relay inputs (22023)';
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 12. The anon role: executes every function, but cannot touch orbit2 directly
-- ---------------------------------------------------------------------------------------------------------------
grant usage on schema t to anon;
grant execute on all functions in schema t to anon;
grant select on t.s to anon;
select t.reset();
set role anon;
do $$
declare s uuid; a text := t.auth(51); r jsonb; l text;
begin
  assert current_user = 'anon';
  s := (public.orbit2_create_space(a)::jsonb ->> 'space')::uuid;
  r := public.orbit2_push(s, a, jsonb_build_array(t.doc(t.k(1), t.ts(), t.blob(20))))::jsonb;
  assert r = '{"results":["ok"],"rev":1}'::jsonb, 'anon push: ' || r::text;
  r := public.orbit2_pull(s, a, 0, 10)::jsonb;
  assert jsonb_array_length(r -> 'docs') = 1, 'anon pull';
  assert public.orbit2_check(s, a)::jsonb = '{"docs":1,"bytes":20,"rev":1}', 'anon check';
  l := public.orbit2_pair_open(s, a, t.nonce(51), t.msg(51))::jsonb ->> 'lookup';
  assert public.orbit2_pair_peek(l)::jsonb ->> 'state' = 'open', 'anon peek';
  assert public.orbit2_pair_join(l, t.nonce(51), t.msg(52), t.tag(52))::jsonb ->> 'state' = 'joined', 'anon join';
  assert public.orbit2_pair_poll(s, a, l)::jsonb ->> 'state' = 'joined', 'anon poll';
  assert public.orbit2_pair_deliver(s, a, l, t.msg(52), '1.BOX')::jsonb ->> 'state' = 'delivered', 'anon deliver';
  assert public.orbit2_pair_fetch(l, t.msg(52))::jsonb ->> 'state' = 'fetched', 'anon fetch';
  assert public.orbit2_pair_close(s, a, l)::jsonb ->> 'state' = 'fetched', 'anon close';
  assert public.orbit2_pair_reject(s, a, l, t.msg(52))::jsonb ->> 'state' = 'gone', 'anon reject';

  assert t.err('select count(*) from orbit2.docs') = '42501', 'anon select docs';
  assert t.err('select count(*) from orbit2.spaces') = '42501', 'anon select spaces';
  assert t.err('select count(*) from orbit2.pairings') = '42501', 'anon select pairings';
  assert t.err('update orbit2.limits set value = 0 where true') = '42501', 'anon update limits';
  assert t.err('delete from orbit2.counters where true') = '42501', 'anon delete counters';
  assert t.err('insert into orbit2.totals values (2, 0)') = '42501', 'anon insert totals';
  assert t.err(format('select orbit2.check_auth(%L, %L)', s, a)) = '42501', 'anon helper';
  assert t.err('select orbit2.lim(''space_max_docs'')') = '42501', 'anon helper lim';

  assert public.orbit2_delete_space(s, a)::jsonb = '{"ok":true}', 'anon delete';
  raise notice 'PASS: 12 anon: functions yes, tables no';
end $$;
reset role;

-- ---------------------------------------------------------------------------------------------------------------
-- 13. Lazy cleanup inside create_space (bounded by cleanup_max_rows)
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare
  empty_old uuid; empty_new uuid; stale uuid; busy_old uuid; v1 uuid; v2 uuid; v3 uuid; tot bigint;
begin
  perform t.reset();
  delete from orbit2.spaces where true;
  update orbit2.totals set bytes = 0, docs = 0 where id = 1;
  empty_old := t.space(61); empty_new := t.space(62); stale := t.space(63); busy_old := t.space(64);
  perform public.orbit2_push(stale, t.auth(63), jsonb_build_array(t.doc(t.k(1), t.ts(), t.blob(77))));
  perform public.orbit2_push(busy_old, t.auth(64), jsonb_build_array(t.doc(t.k(1), t.ts(), t.blob(10))));
  update orbit2.spaces set created_at = now() - interval '2 days' where id in (empty_old, busy_old);
  update orbit2.spaces set created_at = now() - interval '23 hours' where id = empty_new;
  update orbit2.spaces set created_at = now() - interval '500 days', last_seen_at = now() - interval '401 days'
   where id = stale;
  tot := (select bytes from orbit2.totals);
  perform t.space(65);
  assert not exists (select 1 from orbit2.spaces where id = empty_old), 'empty space older than a day removed';
  assert not exists (select 1 from orbit2.spaces where id = stale), 'space unseen for 400+ days removed';
  assert exists (select 1 from orbit2.spaces where id = empty_new), 'young empty space kept';
  assert exists (select 1 from orbit2.spaces where id = busy_old), 'old space with docs kept';
  assert (select bytes from orbit2.totals) = tot - 77, 'totals follow cleanup';
  -- bounded per call
  update orbit2.limits set value = 2 where name = 'cleanup_max_rows';
  v1 := t.space(66); v2 := t.space(67); v3 := t.space(68);
  update orbit2.spaces set created_at = now() - interval '2 days' where id in (v1, v2, v3);
  perform t.space(69);
  assert (select count(*) from orbit2.spaces where id in (v1, v2, v3)) = 1, 'at most cleanup_max_rows per call';
  perform t.reset();
  perform t.invariants();
  raise notice 'PASS: 13 lazy cleanup';
end $$;

select t.invariants();
do $$ begin raise notice 'ALL ORBIT2 SQL TESTS PASSED'; end $$;
