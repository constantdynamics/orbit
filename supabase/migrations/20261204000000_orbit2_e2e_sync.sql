-- Orbit v2 end-to-end encrypted sync + code-pairing relay (PROTOCOL v2, sections 4 and 6.3).
--
-- The server only ever sees:
--   * spaces: sha256(auth) where auth = HKDF(M, "auth") (M never leaves the devices),
--   * docs:   {k (HMAC of coll/id), updated_at (plaintext, for last-writer-wins), blob (AES-GCM ciphertext)},
--   * pairings: CPace messages (Ya, Yb, tag_b) and an AES-GCM box sealed with the CPace session key.
--
-- Everything lives in the private schema `orbit2` (not exposed through PostgREST, RLS on, no policies, no table
-- privileges for anon/authenticated). The anon key reaches it only through the SECURITY DEFINER functions in
-- `public` below, which all return `json`, run with `search_path = ''` and `statement_timeout = '15s'`.
--
-- Error contract (clients map SQLSTATE codes, never message text):
--   28000 bad space/auth · OR429 rate limit / capacity · OR413 call too large · 22023 malformed parameters.
--   Anything else is a server error.
--
-- This file replaces 20261203000000_orbit2_sync.sql (never deployed; only applied to local test databases). It starts
-- by removing every object of that draft, so it is safe on a database where the draft was applied.
--
-- Storage limits (deviation from PROTOCOL v2 §4, which counted blob characters only): the hosting project is a
-- shared FREE-plan database (500 MB, other apps live in it too); when it is full Supabase makes the WHOLE project
-- read-only. So quotas count STORAGE, not just blob text: every stored doc is charged its blob length plus
-- `doc_overhead_bytes` (320: heap tuple, primary-key and (space_id, rev) index entries measure 235-265 bytes per row
-- on PG16), and the caps are far below the plan's headroom: 20 000 docs and 16 MiB per space, 128 MiB over all
-- spaces (large blobs take about 1.05x their length on disk, so 128 MiB of storage is about 135 MiB on disk).
-- An operator can list and delete abusive spaces with orbit2.admin_spaces() / orbit2.admin_delete_space() (section 5).

-- ---------------------------------------------------------------------------------------------------------------
-- 0. Defensive drops of the v1 draft (exact old signatures).
-- ---------------------------------------------------------------------------------------------------------------
drop function if exists public.orbit2_make_code(uuid, text);
drop function if exists public.orbit2_redeem_code(text);
drop function if exists public.orbit2_create_space(text);
drop function if exists public.orbit2_push(uuid, text, jsonb);
drop function if exists public.orbit2_pull(uuid, text, bigint, integer);
drop function if exists public.orbit2_delete_space(uuid, text);
drop function if exists orbit2.check_key(uuid, text);
drop table if exists orbit2.pair_codes;

-- The draft's docs/spaces tables had another shape (coll/id/data plaintext columns, global rev sequence).
-- Drop them only when they still have that old shape, so re-running this migration keeps real data.
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'orbit2' and table_name = 'docs' and column_name = 'data') then
    drop table orbit2.docs;
  end if;
  if exists (select 1 from information_schema.tables where table_schema = 'orbit2' and table_name = 'spaces')
     and not exists (select 1 from information_schema.columns
                      where table_schema = 'orbit2' and table_name = 'spaces' and column_name = 'doc_count') then
    drop table orbit2.spaces cascade;
  end if;
end $$;
drop sequence if exists orbit2.rev_seq;

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Schema and tables.
-- ---------------------------------------------------------------------------------------------------------------
create schema if not exists orbit2;
revoke all on schema orbit2 from public, anon, authenticated;

create table if not exists orbit2.spaces (
  id           uuid primary key default gen_random_uuid(),
  secret_hash  bytea not null unique check (octet_length(secret_hash) = 32),
  rev          bigint not null default 0 check (rev >= 0),
  doc_count    int not null default 0 check (doc_count >= 0),
  bytes        bigint not null default 0 check (bytes >= 0),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists spaces_last_seen on orbit2.spaces (last_seen_at);
create index if not exists spaces_empty_created on orbit2.spaces (created_at) where doc_count = 0;

create table if not exists orbit2.docs (
  space_id   uuid not null references orbit2.spaces (id) on delete cascade,
  k          text not null check (k ~ '^[A-Za-z0-9_-]{32}$'),
  updated_at text not null check (updated_at ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$'),
  blob       text not null check (length(blob) <= 65536 and blob ~ '^1\.[A-Za-z0-9_-]+$'),
  rev        bigint not null,
  primary key (space_id, k)
);
create index if not exists docs_space_rev on orbit2.docs (space_id, rev);

create table if not exists orbit2.pairings (
  lookup     text primary key check (lookup ~ '^[A-HJ-NP-Z2-9]{3}$'),
  tries      int not null default 0,                 -- pair_peek + pair_join calls that found this row
  space_id   uuid not null references orbit2.spaces (id) on delete cascade,
  nonce      text not null check (nonce ~ '^[A-Za-z0-9_-]{22}$'),
  msg_a      text not null check (msg_a ~ '^[A-Za-z0-9_-]{43}$'),
  msg_b      text check (msg_b ~ '^[A-Za-z0-9_-]{43}$'),
  tag_b      text check (tag_b ~ '^[A-Za-z0-9_-]{86}$'),
  box        text check (length(box) <= 512 and box ~ '^1\.[A-Za-z0-9_-]+$'),
  state      text not null check (state in ('open', 'joined', 'delivered', 'fetched', 'rejected', 'superseded', 'closed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table orbit2.pairings add column if not exists tries int not null default 0;
create index if not exists pairings_space on orbit2.pairings (space_id);
create index if not exists pairings_expires on orbit2.pairings (expires_at);

-- Global rate-limit counters: one row per (bucket, fixed window).
create table if not exists orbit2.counters (
  bucket       text not null,
  window_start timestamptz not null,
  n            int not null,
  primary key (bucket, window_start)
);

-- Global totals (single row): blob characters and documents over all spaces, for the global storage cap.
create table if not exists orbit2.totals (
  id    int primary key check (id = 1),
  bytes bigint not null default 0,
  docs  bigint not null default 0
);
alter table orbit2.totals add column if not exists docs bigint not null default 0;
insert into orbit2.totals (id, bytes, docs) values (1, 0, 0) on conflict (id) do nothing;
-- Recount from the spaces (exact: the share lock waits for running pushes and blocks new ones until commit).
do $$
begin
  lock table orbit2.spaces in share mode;
  update orbit2.totals
     set bytes = (select coalesce(sum(bytes), 0) from orbit2.spaces),
         docs  = (select coalesce(sum(doc_count), 0) from orbit2.spaces)
   where id = 1;
end $$;

-- Tunable limits (PROTOCOL v2 §4, storage caps lowered: see the header). Kept in a table so an operator, and the SQL
-- tests, can change them without redeploying functions. "Storage" = blob characters + docs * doc_overhead_bytes.
create table if not exists orbit2.limits (
  name  text primary key,
  value bigint not null check (value >= 0)
);
insert into orbit2.limits (name, value) values
  ('create_space_per_hour',   30),
  ('pair_open_per_hour',      60),
  ('pair_lookup_per_10min',  300),        -- pair_peek + pair_join that find no row
  ('pair_tries_per_lookup',   20),        -- pair_peek + pair_join that find one pairing row
  ('active_pairings',        100),
  ('space_max_docs',       20000),
  ('space_max_bytes',   16777216),        -- 16 MiB of storage per space
  ('total_max_bytes',  134217728),        -- 128 MiB of storage over all spaces
  ('doc_overhead_bytes',     320),        -- storage charged per stored doc on top of its blob characters
  ('push_max_items',         500),
  ('push_max_bytes',     1048576),        -- p_docs as jsonb text
  ('pull_max_rows',          500),
  ('pull_max_bytes',     1048576),        -- blob text per pull page (always at least one row)
  ('cleanup_max_rows',       100)
on conflict (name) do nothing;
-- Databases where an earlier version of this file ran keep their tuned values, but not the old (too large) defaults.
update orbit2.limits set value = 20000     where name = 'space_max_docs'  and value = 200000;
update orbit2.limits set value = 16777216  where name = 'space_max_bytes' and value = 104857600;
update orbit2.limits set value = 134217728 where name = 'total_max_bytes' and value = 419430400;

alter table orbit2.spaces   enable row level security;
alter table orbit2.docs     enable row level security;
alter table orbit2.pairings enable row level security;
alter table orbit2.counters enable row level security;
alter table orbit2.totals   enable row level security;
alter table orbit2.limits   enable row level security;

revoke all on all tables in schema orbit2 from public, anon, authenticated;
revoke all on all sequences in schema orbit2 from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Internal helpers (schema orbit2, not executable by API roles).
-- ---------------------------------------------------------------------------------------------------------------

-- A limit by name; a missing row is a server error.
create or replace function orbit2.lim(p_name text)
returns bigint language plpgsql stable set search_path = '' as $$
declare v bigint;
begin
  select value into v from orbit2.limits where name = p_name;
  if v is null then
    raise exception 'orbit2: limit % missing', p_name;
  end if;
  return v;
end $$;

-- Space credentials: auth must be 43 base64url chars and hash to the space's secret_hash. Else 28000.
create or replace function orbit2.check_auth(p_space uuid, p_auth text)
returns void language plpgsql stable set search_path = '' as $$
begin
  if p_space is null or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{43}$' then
    raise sqlstate '28000' using message = 'orbit2: auth';
  end if;
  perform 1 from orbit2.spaces where id = p_space and secret_hash = sha256(convert_to(p_auth, 'UTF8'));
  if not found then
    raise sqlstate '28000' using message = 'orbit2: auth';
  end if;
end $$;

-- Global fixed-window rate limit. The increment and the check are one atomic upsert; a rejected call raises OR429,
-- which also rolls back its own increment (so the counter stays at the cap until the window ends).
create or replace function orbit2.rate_bump(p_bucket text, p_window interval, p_cap bigint)
returns void language plpgsql set search_path = '' as $$
declare
  v_start timestamptz := date_bin(p_window, now(), timestamptz '2000-01-01 00:00:00+00');
  v_n int;
begin
  delete from orbit2.counters where window_start < now() - interval '1 day';
  insert into orbit2.counters as c (bucket, window_start, n) values (p_bucket, v_start, 1)
  on conflict (bucket, window_start) do update set n = c.n + 1
  returning c.n into v_n;
  if v_n > p_cap then
    raise sqlstate 'OR429' using message = 'orbit2: rate limit';
  end if;
end $$;

-- Remove pairings that expired more than 5 minutes ago.
create or replace function orbit2.purge_pairings()
returns void language plpgsql set search_path = '' as $$
begin
  delete from orbit2.pairings where expires_at < now() - interval '5 minutes';
end $$;

-- Seconds left until ts (server clock), never negative.
create or replace function orbit2.secs_left(p_ts timestamptz)
returns int language sql stable set search_path = '' as $$
  select greatest(0, ceil(extract(epoch from (p_ts - now()))))::int
$$;

-- Canonical toISOString() timestamp → timestamptz, or null when it is not a real UTC date-time
-- (regex plus calendar ranges, so no exception and no subtransaction per item).
create or replace function orbit2.parse_ts(p text)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare y int; mo int; d int; h int; mi int; s int; ms int;
begin
  if p is null or p !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$' then
    return null;
  end if;
  y := substr(p, 1, 4)::int;  mo := substr(p, 6, 2)::int;  d := substr(p, 9, 2)::int;
  h := substr(p, 12, 2)::int; mi := substr(p, 15, 2)::int; s := substr(p, 18, 2)::int; ms := substr(p, 21, 3)::int;
  if y < 1 or mo < 1 or mo > 12 or d < 1 or h > 23 or mi > 59 or s > 59 then
    return null;
  end if;
  if d > extract(day from (make_date(y, mo, 1) + interval '1 month' - interval '1 day')) then
    return null;
  end if;
  return make_timestamptz(y, mo, d, h, mi, s + ms / 1000.0, 'UTC');
end $$;

revoke all on function orbit2.lim(text) from public, anon, authenticated;
revoke all on function orbit2.check_auth(uuid, text) from public, anon, authenticated;
revoke all on function orbit2.rate_bump(text, interval, bigint) from public, anon, authenticated;
revoke all on function orbit2.purge_pairings() from public, anon, authenticated;
revoke all on function orbit2.secs_left(timestamptz) from public, anon, authenticated;
revoke all on function orbit2.parse_ts(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Spaces and documents.
-- ---------------------------------------------------------------------------------------------------------------

-- orbit2_create_space(p_auth) → {space}
-- The 30/hour limit is global (no per-IP limits, PROTOCOL §4): an anonymous caller can use it up, which blocks new
-- pairings and key rotation (never sync of existing spaces) while the attack lasts. Accepted risk; during an attack
-- an operator can raise it: update orbit2.limits set value = 300 where name = 'create_space_per_hour';
create or replace function public.orbit2_create_space(p_auth text)
returns json language plpgsql security definer set search_path = '' set statement_timeout = '15s' as $$
declare
  v_id uuid;
  v_freed bigint;
  v_freed_docs bigint;
begin
  if p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{43}$' then
    raise sqlstate '22023' using message = 'orbit2: p_auth';
  end if;
  perform orbit2.rate_bump('create_space', interval '1 hour', orbit2.lim('create_space_per_hour'));

  -- Lazy cleanup (bounded): spaces that never received a document within a day, and spaces unseen for 400 days.
  with victims as (
    select id from orbit2.spaces
     where (doc_count = 0 and created_at < now() - interval '1 day')
        or last_seen_at < now() - interval '400 days'
     limit orbit2.lim('cleanup_max_rows')
     for update skip locked
  ), del as (
    delete from orbit2.spaces s using victims v where s.id = v.id returning s.bytes, s.doc_count
  )
  select coalesce(sum(bytes), 0), coalesce(sum(doc_count), 0) into v_freed, v_freed_docs from del;
  if v_freed <> 0 or v_freed_docs <> 0 then
    update orbit2.totals set bytes = bytes - v_freed, docs = docs - v_freed_docs where id = 1;
  end if;

  insert into orbit2.spaces (secret_hash) values (sha256(convert_to(p_auth, 'UTF8')))
  on conflict (secret_hash) do nothing
  returning id into v_id;
  if v_id is null then
    raise sqlstate '22023' using message = 'orbit2: p_auth in use';
  end if;
  return json_build_object('space', v_id::text);
end $$;

-- orbit2_check(p_space, p_auth) → {docs, bytes, rev}
create or replace function public.orbit2_check(p_space uuid, p_auth text)
returns json language plpgsql security definer set search_path = '' set statement_timeout = '15s' as $$
declare r record;
begin
  perform orbit2.check_auth(p_space, p_auth);
  select doc_count, bytes, rev into r from orbit2.spaces where id = p_space;
  return json_build_object('docs', r.doc_count, 'bytes', r.bytes, 'rev', r.rev);
end $$;

-- orbit2_push(p_space, p_auth, p_docs [{k, updated_at, blob}]) → {results: text[], rev}
create or replace function public.orbit2_push(p_space uuid, p_auth text, p_docs jsonb)
returns json language plpgsql security definer set search_path = '' set statement_timeout = '15s' as $$
declare
  v_max_docs  bigint := orbit2.lim('space_max_docs');
  v_max_bytes bigint := orbit2.lim('space_max_bytes');
  v_max_total bigint := orbit2.lim('total_max_bytes');
  v_ovh       bigint := orbit2.lim('doc_overhead_bytes');
  v_clock     timestamptz := now() + interval '5 minutes';
  v_base      bigint;
  v_docs      bigint;
  v_bytes     bigint;
  v_total     bigint;
  v_tdocs     bigint;
  v_applied   bigint := 0;
  v_delta     bigint := 0;
  v_added     bigint := 0;
  v_results   text[] := '{}';
  d jsonb; v_k text; v_u text; v_b text; v_ts timestamptz; v_len int; v_grow bigint;
  v_old_u text; v_old_len int;
begin
  perform orbit2.check_auth(p_space, p_auth);
  if p_docs is null or jsonb_typeof(p_docs) <> 'array' then
    raise sqlstate '22023' using message = 'orbit2: p_docs';
  end if;
  if jsonb_array_length(p_docs) > orbit2.lim('push_max_items')
     or octet_length(p_docs::text) > orbit2.lim('push_max_bytes') then
    raise sqlstate 'OR413' using message = 'orbit2: push too large';
  end if;

  -- Lock the space row first and keep the lock until commit: within a space, commit order == rev order.
  update orbit2.spaces set last_seen_at = now() where id = p_space
  returning rev, doc_count, bytes into v_base, v_docs, v_bytes;
  if not found then
    raise sqlstate '28000' using message = 'orbit2: auth';
  end if;
  select bytes, docs into v_total, v_tdocs from orbit2.totals where id = 1;

  for d in select e.value from jsonb_array_elements(p_docs) with ordinality as e(value, i) order by e.i loop
    -- invalid: shape and canonical formats
    if jsonb_typeof(d) is distinct from 'object'
       or jsonb_typeof(d -> 'k') is distinct from 'string'
       or jsonb_typeof(d -> 'updated_at') is distinct from 'string'
       or jsonb_typeof(d -> 'blob') is distinct from 'string' then
      v_results := v_results || 'invalid'::text;
      continue;
    end if;
    v_k := d ->> 'k';
    v_u := d ->> 'updated_at';
    v_b := d ->> 'blob';
    v_len := length(v_b);
    v_ts := orbit2.parse_ts(v_u);
    if v_k !~ '^[A-Za-z0-9_-]{32}$' or v_ts is null or v_len > 65536 or v_b !~ '^1\.[A-Za-z0-9_-]+$' then
      v_results := v_results || 'invalid'::text;
      continue;
    end if;
    -- clock: more than 5 minutes ahead of the server
    if v_ts > v_clock then
      v_results := v_results || 'clock'::text;
      continue;
    end if;

    select updated_at, length(blob) into v_old_u, v_old_len
      from orbit2.docs where space_id = p_space and k = v_k;
    if not found then
      -- storage = blob characters + docs * doc_overhead_bytes (per space and over all spaces)
      if v_docs + 1 > v_max_docs
         or v_bytes + v_len + (v_docs + 1) * v_ovh > v_max_bytes
         or v_total + v_len + (v_tdocs + 1) * v_ovh > v_max_total then
        v_results := v_results || 'quota'::text;
        continue;
      end if;
      v_applied := v_applied + 1;
      insert into orbit2.docs (space_id, k, updated_at, blob, rev)
      values (p_space, v_k, v_u, v_b, v_base + v_applied);
      v_docs := v_docs + 1;
      v_tdocs := v_tdocs + 1;
      v_added := v_added + 1;
      v_bytes := v_bytes + v_len;
      v_total := v_total + v_len;
      v_delta := v_delta + v_len;
      v_results := v_results || 'ok'::text;
    elsif v_u = v_old_u collate "C" then
      v_results := v_results || 'ok'::text;            -- same version: no-op
    elsif v_u < v_old_u collate "C" then
      v_results := v_results || 'stale'::text;         -- server copy is strictly newer
    else
      v_grow := v_len - v_old_len;
      if v_grow > 0 and (v_bytes + v_grow + v_docs * v_ovh > v_max_bytes
                         or v_total + v_grow + v_tdocs * v_ovh > v_max_total) then
        v_results := v_results || 'quota'::text;
        continue;
      end if;
      v_applied := v_applied + 1;
      update orbit2.docs set updated_at = v_u, blob = v_b, rev = v_base + v_applied
       where space_id = p_space and k = v_k;
      v_bytes := v_bytes + v_grow;
      v_total := v_total + v_grow;
      v_delta := v_delta + v_grow;
      v_results := v_results || 'ok'::text;
    end if;
  end loop;

  update orbit2.spaces set rev = v_base + v_applied, doc_count = v_docs, bytes = v_bytes where id = p_space;
  if v_delta <> 0 or v_added <> 0 then
    update orbit2.totals set bytes = bytes + v_delta, docs = docs + v_added where id = 1;
  end if;
  return json_build_object('results', to_json(v_results), 'rev', v_base + v_applied);
end $$;

-- orbit2_pull(p_space, p_auth, p_since, p_limit) → {docs: [{k, updated_at, blob, rev}], rev, more}
create or replace function public.orbit2_pull(p_space uuid, p_auth text, p_since bigint, p_limit int default 500)
returns json language plpgsql security definer set search_path = '' set statement_timeout = '15s' as $$
declare
  v_limit int;
  v_cap   bigint := orbit2.lim('pull_max_bytes');
  v_docs  json;
  v_last  bigint;
  v_rev   bigint;
begin
  perform orbit2.check_auth(p_space, p_auth);
  if p_since is null or p_since < 0 then
    raise sqlstate '22023' using message = 'orbit2: p_since';
  end if;
  v_limit := least(greatest(coalesce(p_limit, 500), 1), orbit2.lim('pull_max_rows'))::int;

  -- last_seen_at is only for the 400-day cleanup: hour granularity is enough and saves a write per poll.
  update orbit2.spaces set last_seen_at = now()
   where id = p_space and last_seen_at < now() - interval '1 hour';

  select coalesce(json_agg(json_build_object('k', p.k, 'updated_at', p.updated_at, 'blob', p.blob, 'rev', p.rev)
                           order by p.rev), '[]'::json),
         max(p.rev)
    into v_docs, v_last
    from (select c.k, c.updated_at, c.blob, c.rev,
                 row_number() over w as rn,
                 sum(length(c.blob)) over w as run
            from (select k, updated_at, blob, rev from orbit2.docs
                   where space_id = p_space and rev > p_since
                   order by rev limit v_limit) c
          window w as (order by c.rev rows between unbounded preceding and current row)) p
   where p.rn = 1 or p.run <= v_cap;

  v_rev := coalesce(v_last, p_since);
  return json_build_object('docs', v_docs, 'rev', v_rev,
    'more', exists (select 1 from orbit2.docs where space_id = p_space and rev > v_rev));
end $$;

-- orbit2_delete_space(p_space, p_auth) → {ok: true}. Cascades to docs and pairings.
create or replace function public.orbit2_delete_space(p_space uuid, p_auth text)
returns json language plpgsql security definer set search_path = '' set statement_timeout = '15s' as $$
declare v_bytes bigint; v_docs bigint;
begin
  perform orbit2.check_auth(p_space, p_auth);
  delete from orbit2.spaces where id = p_space returning bytes, doc_count into v_bytes, v_docs;
  if coalesce(v_bytes, 0) <> 0 or coalesce(v_docs, 0) <> 0 then
    update orbit2.totals set bytes = bytes - v_bytes, docs = docs - v_docs where id = 1;
  end if;
  return json_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Pairing relay (PROTOCOL v2 §6.3). States: open → joined → delivered → fetched; rejected/superseded/closed.
--    "Expired" = expires_at <= now(), always reported as "gone". Lifetime 10 min from open; join and deliver extend
--    to greatest(expires_at, now() + 3 min) capped at created_at + 15 min.
-- ---------------------------------------------------------------------------------------------------------------

-- A: orbit2_pair_open(p_space, p_auth, p_nonce, p_msg_a) → {lookup, expires_in}
create or replace function public.orbit2_pair_open(p_space uuid, p_auth text, p_nonce text, p_msg_a text)
returns json language plpgsql security definer set search_path = '' set statement_timeout = '15s' as $$
declare
  v_alpha  constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   -- 32 symbols: byte % 32 is unbiased
  v_rand   bytea;
  v_lookup text;
  v_exp    timestamptz := now() + interval '10 minutes';
begin
  perform orbit2.check_auth(p_space, p_auth);
  if p_nonce is null or p_nonce !~ '^[A-Za-z0-9_-]{22}$' or p_msg_a is null or p_msg_a !~ '^[A-Za-z0-9_-]{43}$' then
    raise sqlstate '22023' using message = 'orbit2: pair_open params';
  end if;
  perform orbit2.rate_bump('pair_open', interval '1 hour', orbit2.lim('pair_open_per_hour'));
  perform orbit2.purge_pairings();

  update orbit2.pairings set state = 'superseded'
   where space_id = p_space and state in ('open', 'joined', 'delivered') and expires_at > now();

  if (select count(*) from orbit2.pairings
       where state in ('open', 'joined', 'delivered') and expires_at > now()) >= orbit2.lim('active_pairings') then
    raise sqlstate 'OR429' using message = 'orbit2: too many active pairings';
  end if;

  for i in 1 .. 50 loop
    v_rand := uuid_send(gen_random_uuid());   -- bytes 0..2 of a v4 uuid are fully random
    v_lookup := substr(v_alpha, 1 + get_byte(v_rand, 0) % 32, 1)
             || substr(v_alpha, 1 + get_byte(v_rand, 1) % 32, 1)
             || substr(v_alpha, 1 + get_byte(v_rand, 2) % 32, 1);
    insert into orbit2.pairings (lookup, space_id, nonce, msg_a, state, expires_at)
    values (v_lookup, p_space, p_nonce, p_msg_a, 'open', v_exp)
    on conflict (lookup) do nothing;
    if found then
      return json_build_object('lookup', v_lookup, 'expires_in', orbit2.secs_left(v_exp));
    end if;
  end loop;
  raise sqlstate 'OR429' using message = 'orbit2: no free lookup';
end $$;

-- A: orbit2_pair_poll(p_space, p_auth, p_lookup) → {state, msg_b?, tag_b?, expires_in?}
create or replace function public.orbit2_pair_poll(p_space uuid, p_auth text, p_lookup text)
returns json language plpgsql security definer set search_path = '' set statement_timeout = '15s' as $$
declare r record;
begin
  perform orbit2.check_auth(p_space, p_auth);
  if p_lookup is null or p_lookup !~ '^[A-HJ-NP-Z2-9]{3}$' then
    raise sqlstate '22023' using message = 'orbit2: p_lookup';
  end if;
  select state, msg_b, tag_b, expires_at into r
    from orbit2.pairings where lookup = p_lookup and space_id = p_space and expires_at > now();
  if not found then
    return json_build_object('state', 'gone');
  end if;
  if r.state = 'joined' then
    return json_build_object('state', r.state, 'msg_b', r.msg_b, 'tag_b', r.tag_b,
                             'expires_in', orbit2.secs_left(r.expires_at));
  end if;
  return json_build_object('state', r.state, 'expires_in', orbit2.secs_left(r.expires_at));
end $$;

-- A: orbit2_pair_deliver(p_space, p_auth, p_lookup, p_msg_b, p_box) → {state, expires_in?}
create or replace function public.orbit2_pair_deliver(p_space uuid, p_auth text, p_lookup text, p_msg_b text, p_box text)
returns json language plpgsql security definer set search_path = '' set statement_timeout = '15s' as $$
declare r record;
begin
  perform orbit2.check_auth(p_space, p_auth);
  if p_lookup is null or p_lookup !~ '^[A-HJ-NP-Z2-9]{3}$'
     or p_msg_b is null or p_msg_b !~ '^[A-Za-z0-9_-]{43}$'
     or p_box is null or length(p_box) > 512 or p_box !~ '^1\.[A-Za-z0-9_-]+$' then
    raise sqlstate '22023' using message = 'orbit2: pair_deliver params';
  end if;
  update orbit2.pairings
     set box = p_box, state = 'delivered',
         expires_at = least(greatest(expires_at, now() + interval '3 minutes'), created_at + interval '15 minutes')
   where lookup = p_lookup and space_id = p_space and state = 'joined' and msg_b = p_msg_b and expires_at > now()
  returning state, expires_at into r;
  if found then
    return json_build_object('state', r.state, 'expires_in', orbit2.secs_left(r.expires_at));
  end if;
  -- idempotent retry: same msg_b and box already stored
  select state, expires_at into r from orbit2.pairings
   where lookup = p_lookup and space_id = p_space and msg_b = p_msg_b and box = p_box
     and state in ('delivered', 'fetched') and expires_at > now();
  if found then
    return json_build_object('state', r.state, 'expires_in', orbit2.secs_left(r.expires_at));
  end if;
  return json_build_object('state', 'gone');
end $$;

-- A: orbit2_pair_reject(p_space, p_auth, p_lookup, p_msg_b) → {state, expires_in?}  (bad tag_b or invalid Yb)
create or replace function public.orbit2_pair_reject(p_space uuid, p_auth text, p_lookup text, p_msg_b text)
returns json language plpgsql security definer set search_path = '' set statement_timeout = '15s' as $$
declare r record;
begin
  perform orbit2.check_auth(p_space, p_auth);
  if p_lookup is null or p_lookup !~ '^[A-HJ-NP-Z2-9]{3}$' or p_msg_b is null or p_msg_b !~ '^[A-Za-z0-9_-]{43}$' then
    raise sqlstate '22023' using message = 'orbit2: pair_reject params';
  end if;
  update orbit2.pairings set state = 'rejected'
   where lookup = p_lookup and space_id = p_space and state = 'joined' and msg_b = p_msg_b and expires_at > now()
  returning state, expires_at into r;
  if not found then
    select state, expires_at into r from orbit2.pairings
     where lookup = p_lookup and space_id = p_space and msg_b = p_msg_b and state = 'rejected' and expires_at > now();
  end if;
  if found then
    return json_build_object('state', r.state, 'expires_in', orbit2.secs_left(r.expires_at));
  end if;
  return json_build_object('state', 'gone');
end $$;

-- A: orbit2_pair_close(p_space, p_auth, p_lookup) → {state, expires_in?}
-- Active row (open/joined/delivered) of this space ⇒ closed. Any other live row of this space keeps (and reports)
-- its state, so closing after "fetched" never breaks B's repeatable fetch. Expired / unknown / other space ⇒ gone.
create or replace function public.orbit2_pair_close(p_space uuid, p_auth text, p_lookup text)
returns json language plpgsql security definer set search_path = '' set statement_timeout = '15s' as $$
declare r record;
begin
  perform orbit2.check_auth(p_space, p_auth);
  if p_lookup is null or p_lookup !~ '^[A-HJ-NP-Z2-9]{3}$' then
    raise sqlstate '22023' using message = 'orbit2: p_lookup';
  end if;
  update orbit2.pairings set state = 'closed'
   where lookup = p_lookup and space_id = p_space and state in ('open', 'joined', 'delivered') and expires_at > now()
  returning state, expires_at into r;
  if not found then
    select state, expires_at into r from orbit2.pairings
     where lookup = p_lookup and space_id = p_space and expires_at > now();
  end if;
  if found then
    return json_build_object('state', r.state, 'expires_in', orbit2.secs_left(r.expires_at));
  end if;
  return json_build_object('state', 'gone');
end $$;

-- B: orbit2_pair_peek(p_lookup) → {state: "open", nonce, msg_a, expires_in} | {state: "gone"}
-- Rate limits: a call that finds no row counts against the global 'pair_lookup' bucket (this guards the small lookup
-- space against enumeration); a call that finds a row counts only against that row's own `tries`. So flooding the
-- global bucket with misses never blocks a device that has the right code.
create or replace function public.orbit2_pair_peek(p_lookup text)
returns json language plpgsql security definer set search_path = '' set statement_timeout = '15s' as $$
declare r record;
begin
  if p_lookup is null or p_lookup !~ '^[A-HJ-NP-Z2-9]{3}$' then
    raise sqlstate '22023' using message = 'orbit2: p_lookup';
  end if;
  perform orbit2.purge_pairings();
  update orbit2.pairings set tries = tries + 1
   where lookup = p_lookup and state = 'open' and expires_at > now()
  returning nonce, msg_a, expires_at, tries into r;
  if not found then
    perform orbit2.rate_bump('pair_lookup', interval '10 minutes', orbit2.lim('pair_lookup_per_10min'));
    return json_build_object('state', 'gone');
  end if;
  if r.tries > orbit2.lim('pair_tries_per_lookup') then
    raise sqlstate 'OR429' using message = 'orbit2: too many tries for this lookup';
  end if;
  return json_build_object('state', 'open', 'nonce', r.nonce, 'msg_a', r.msg_a,
                           'expires_in', orbit2.secs_left(r.expires_at));
end $$;

-- B: orbit2_pair_join(p_lookup, p_nonce, p_msg_b, p_tag_b) → {state, expires_in?}
-- B only ever sees joined | delivered | fetched | rejected | gone.
create or replace function public.orbit2_pair_join(p_lookup text, p_nonce text, p_msg_b text, p_tag_b text)
returns json language plpgsql security definer set search_path = '' set statement_timeout = '15s' as $$
declare r record;
begin
  if p_lookup is null or p_lookup !~ '^[A-HJ-NP-Z2-9]{3}$'
     or p_nonce is null or p_nonce !~ '^[A-Za-z0-9_-]{22}$'
     or p_msg_b is null or p_msg_b !~ '^[A-Za-z0-9_-]{43}$'
     or p_tag_b is null or p_tag_b !~ '^[A-Za-z0-9_-]{86}$' then
    raise sqlstate '22023' using message = 'orbit2: pair_join params';
  end if;
  -- Rate limits as in pair_peek: misses count globally, hits against the row's own `tries`.
  update orbit2.pairings
     set msg_b = p_msg_b, tag_b = p_tag_b, state = 'joined', tries = tries + 1,
         expires_at = least(greatest(expires_at, now() + interval '3 minutes'), created_at + interval '15 minutes')
   where lookup = p_lookup and nonce = p_nonce and state = 'open' and expires_at > now()
  returning state, expires_at, tries into r;
  if not found then
    -- idempotent retry: the same lookup + nonce already holds this msg_b and tag_b
    update orbit2.pairings set tries = tries + 1
     where lookup = p_lookup and nonce = p_nonce and msg_b = p_msg_b and tag_b = p_tag_b
       and state in ('joined', 'delivered', 'fetched', 'rejected') and expires_at > now()
    returning state, expires_at, tries into r;
  end if;
  if not found then
    perform orbit2.rate_bump('pair_lookup', interval '10 minutes', orbit2.lim('pair_lookup_per_10min'));
    return json_build_object('state', 'gone');
  end if;
  if r.tries > orbit2.lim('pair_tries_per_lookup') then
    raise sqlstate 'OR429' using message = 'orbit2: too many tries for this lookup';
  end if;
  return json_build_object('state', r.state, 'expires_in', orbit2.secs_left(r.expires_at));
end $$;

-- B: orbit2_pair_fetch(p_lookup, p_msg_b) → {state: "fetched", box, expires_in} | {state: "joined"|"rejected",
-- expires_in} | {state: "gone"}. Repeatable until expiry; never deletes.
create or replace function public.orbit2_pair_fetch(p_lookup text, p_msg_b text)
returns json language plpgsql security definer set search_path = '' set statement_timeout = '15s' as $$
declare r record;
begin
  if p_lookup is null or p_lookup !~ '^[A-HJ-NP-Z2-9]{3}$' or p_msg_b is null or p_msg_b !~ '^[A-Za-z0-9_-]{43}$' then
    raise sqlstate '22023' using message = 'orbit2: pair_fetch params';
  end if;
  update orbit2.pairings set state = 'fetched'
   where lookup = p_lookup and msg_b = p_msg_b and state in ('delivered', 'fetched') and expires_at > now()
  returning state, box, expires_at into r;
  if found then
    return json_build_object('state', r.state, 'box', r.box, 'expires_in', orbit2.secs_left(r.expires_at));
  end if;
  select state, expires_at into r from orbit2.pairings
   where lookup = p_lookup and msg_b = p_msg_b and state in ('joined', 'rejected') and expires_at > now();
  if found then
    return json_build_object('state', r.state, 'expires_in', orbit2.secs_left(r.expires_at));
  end if;
  return json_build_object('state', 'gone');
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 5. Operator tools (SQL editor as postgres; never executable by API roles). When the global storage cap is reached
--    (every push of a new doc answers "quota"), find the spaces that use the most storage and delete abusive ones:
--      select * from orbit2.admin_spaces(20);
--      select orbit2.admin_delete_space('<space uuid>');
--    Deleting a space only removes ciphertext; its devices see "Deze koppeling werkt niet meer" and can re-pair.
-- ---------------------------------------------------------------------------------------------------------------
create or replace function orbit2.admin_spaces(p_limit int default 20)
returns table (space uuid, docs int, bytes bigint, storage bigint, created_at timestamptz, last_seen_at timestamptz)
language sql stable set search_path = '' as $$
  select s.id, s.doc_count, s.bytes, s.bytes + s.doc_count * orbit2.lim('doc_overhead_bytes'), s.created_at, s.last_seen_at
    from orbit2.spaces s
   order by 4 desc, s.created_at
   limit greatest(coalesce(p_limit, 20), 1)
$$;

create or replace function orbit2.admin_delete_space(p_space uuid)
returns json language plpgsql set search_path = '' as $$
declare v_bytes bigint; v_docs bigint;
begin
  delete from orbit2.spaces where id = p_space returning bytes, doc_count into v_bytes, v_docs;
  if not found then
    return json_build_object('deleted', false);
  end if;
  update orbit2.totals set bytes = bytes - v_bytes, docs = docs - v_docs where id = 1;
  return json_build_object('deleted', true, 'docs', v_docs, 'bytes', v_bytes);
end $$;

revoke all on function orbit2.admin_spaces(int) from public, anon, authenticated;
revoke all on function orbit2.admin_delete_space(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 6. Privileges: API roles may only EXECUTE the public functions.
-- ---------------------------------------------------------------------------------------------------------------
revoke all on function public.orbit2_create_space(text) from public;
revoke all on function public.orbit2_check(uuid, text) from public;
revoke all on function public.orbit2_push(uuid, text, jsonb) from public;
revoke all on function public.orbit2_pull(uuid, text, bigint, int) from public;
revoke all on function public.orbit2_delete_space(uuid, text) from public;
revoke all on function public.orbit2_pair_open(uuid, text, text, text) from public;
revoke all on function public.orbit2_pair_poll(uuid, text, text) from public;
revoke all on function public.orbit2_pair_deliver(uuid, text, text, text, text) from public;
revoke all on function public.orbit2_pair_reject(uuid, text, text, text) from public;
revoke all on function public.orbit2_pair_close(uuid, text, text) from public;
revoke all on function public.orbit2_pair_peek(text) from public;
revoke all on function public.orbit2_pair_join(text, text, text, text) from public;
revoke all on function public.orbit2_pair_fetch(text, text) from public;

grant execute on function public.orbit2_create_space(text) to anon, authenticated;
grant execute on function public.orbit2_check(uuid, text) to anon, authenticated;
grant execute on function public.orbit2_push(uuid, text, jsonb) to anon, authenticated;
grant execute on function public.orbit2_pull(uuid, text, bigint, int) to anon, authenticated;
grant execute on function public.orbit2_delete_space(uuid, text) to anon, authenticated;
grant execute on function public.orbit2_pair_open(uuid, text, text, text) to anon, authenticated;
grant execute on function public.orbit2_pair_poll(uuid, text, text) to anon, authenticated;
grant execute on function public.orbit2_pair_deliver(uuid, text, text, text, text) to anon, authenticated;
grant execute on function public.orbit2_pair_reject(uuid, text, text, text) to anon, authenticated;
grant execute on function public.orbit2_pair_close(uuid, text, text) to anon, authenticated;
grant execute on function public.orbit2_pair_peek(text) to anon, authenticated;
grant execute on function public.orbit2_pair_join(text, text, text, text) to anon, authenticated;
grant execute on function public.orbit2_pair_fetch(text, text) to anon, authenticated;
