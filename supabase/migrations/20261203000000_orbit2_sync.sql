-- Orbit v2 sync — capability-based "spaces", no user accounts.
--
-- A device holds (space_id, secret). The server only stores sha256(secret).
-- Pairing another device = handing it the same pair (QR code, or a short
-- one-time code). Tables live in a private schema with RLS on and no policies;
-- the anon key reaches them only through the SECURITY DEFINER functions below.
-- Conflict rule: last writer wins per document, on the client's updated_at.

create schema if not exists orbit2;
revoke all on schema orbit2 from public, anon, authenticated;

create table if not exists orbit2.spaces (
  id           uuid primary key default gen_random_uuid(),
  secret_hash  bytea not null,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create sequence if not exists orbit2.rev_seq;

create table if not exists orbit2.docs (
  space_id   uuid not null references orbit2.spaces(id) on delete cascade,
  coll       text not null check (coll in ('tasks','lists','categories','moments','exceptions','prepChecks','dayPlans','sessions','settings','timer')),
  id         text not null check (length(id) between 1 and 200),
  updated_at text not null check (length(updated_at) between 20 and 40),
  deleted    boolean not null default false,
  data       jsonb not null,
  rev        bigint not null default nextval('orbit2.rev_seq'),
  primary key (space_id, coll, id)
);
create index if not exists docs_space_rev on orbit2.docs (space_id, rev);

create table if not exists orbit2.pair_codes (
  code       text primary key,
  space_id   uuid not null references orbit2.spaces(id) on delete cascade,
  secret     text not null,
  expires_at timestamptz not null
);

alter table orbit2.spaces enable row level security;
alter table orbit2.docs enable row level security;
alter table orbit2.pair_codes enable row level security;

-- ---------------------------------------------------------------------------

create or replace function orbit2.check_key(p_space uuid, p_secret text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_secret is null or length(p_secret) < 24 then
    raise exception 'orbit: ongeldige sleutel' using errcode = '28000';
  end if;
  update orbit2.spaces set last_seen_at = now()
   where id = p_space and secret_hash = sha256(convert_to(p_secret, 'UTF8'));
  if not found then
    raise exception 'orbit: onbekende ruimte of sleutel' using errcode = '28000';
  end if;
end $$;

create or replace function public.orbit2_create_space(p_secret text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_secret is null or length(p_secret) < 24 or length(p_secret) > 200 then
    raise exception 'orbit: sleutel te kort';
  end if;
  insert into orbit2.spaces (secret_hash) values (sha256(convert_to(p_secret, 'UTF8'))) returning id into v_id;
  return v_id;
end $$;

-- p_docs: [{coll, id, updated_at, deleted, data}], at most 500 per call.
create or replace function public.orbit2_push(p_space uuid, p_secret text, p_docs jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d jsonb;
  v_applied int := 0;
  v_rev bigint;
begin
  perform orbit2.check_key(p_space, p_secret);
  if jsonb_typeof(p_docs) <> 'array' or jsonb_array_length(p_docs) > 500 then
    raise exception 'orbit: ongeldige batch';
  end if;
  if (select count(*) from orbit2.docs where space_id = p_space) > 50000 then
    raise exception 'orbit: ruimte is vol';
  end if;
  for d in select value from jsonb_array_elements(p_docs) loop
    continue when octet_length((d->'data')::text) > 65536;
    insert into orbit2.docs as t (space_id, coll, id, updated_at, deleted, data)
    values (p_space, d->>'coll', d->>'id', d->>'updated_at', coalesce((d->>'deleted')::boolean, false), d->'data')
    on conflict (space_id, coll, id) do update
      set updated_at = excluded.updated_at,
          deleted    = excluded.deleted,
          data       = excluded.data,
          rev        = nextval('orbit2.rev_seq')
      where t.updated_at < excluded.updated_at;
    if found then v_applied := v_applied + 1; end if;
  end loop;
  select coalesce(max(rev), 0) into v_rev from orbit2.docs where space_id = p_space;
  return jsonb_build_object('applied', v_applied, 'rev', v_rev);
end $$;

create or replace function public.orbit2_pull(p_space uuid, p_secret text, p_since bigint, p_limit int default 500)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 500), 1), 1000);
  v_docs jsonb;
  v_rev bigint;
  v_n int;
begin
  perform orbit2.check_key(p_space, p_secret);
  select coalesce(jsonb_agg(jsonb_build_object(
           'coll', coll, 'id', id, 'updated_at', updated_at, 'deleted', deleted, 'data', data, 'rev', rev
         ) order by rev), '[]'::jsonb),
         max(rev), count(*)
    into v_docs, v_rev, v_n
    from (select * from orbit2.docs
           where space_id = p_space and rev > coalesce(p_since, 0)
           order by rev limit v_limit) page;
  return jsonb_build_object('docs', v_docs, 'rev', coalesce(v_rev, p_since, 0), 'more', v_n >= v_limit);
end $$;

-- Short one-time code (10 minutes) as an alternative to scanning the QR.
create or replace function public.orbit2_make_code(p_space uuid, p_secret text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  -- 32 symbols (no I, O, 0, 1), so "byte % 32" is unbiased.
  v_alpha text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  v_bytes bytea;
  i int;
begin
  perform orbit2.check_key(p_space, p_secret);
  delete from orbit2.pair_codes where expires_at < now() or space_id = p_space;
  loop
    -- Strong randomness from gen_random_uuid(); bytes 0-5 and 9-10 carry no version/variant bits.
    v_bytes := uuid_send(gen_random_uuid());
    v_code := '';
    foreach i in array array[0, 1, 2, 3, 4, 5, 9, 10] loop
      v_code := v_code || substr(v_alpha, 1 + get_byte(v_bytes, i) % 32, 1);
    end loop;
    exit when not exists (select 1 from orbit2.pair_codes where code = v_code);
  end loop;
  insert into orbit2.pair_codes (code, space_id, secret, expires_at)
  values (v_code, p_space, p_secret, now() + interval '10 minutes');
  return jsonb_build_object('code', v_code, 'expires_at', now() + interval '10 minutes');
end $$;

create or replace function public.orbit2_redeem_code(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  delete from orbit2.pair_codes where expires_at < now();
  delete from orbit2.pair_codes
   where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')) and expires_at > now()
  returning space_id, secret into r;
  if r is null then
    raise exception 'orbit: code ongeldig of verlopen';
  end if;
  return jsonb_build_object('space', r.space_id, 'secret', r.secret);
end $$;

-- "Ontkoppelen en cloudkopie wissen".
create or replace function public.orbit2_delete_space(p_space uuid, p_secret text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform orbit2.check_key(p_space, p_secret);
  delete from orbit2.spaces where id = p_space;
end $$;

revoke all on function orbit2.check_key(uuid, text) from public, anon, authenticated;
revoke all on function public.orbit2_create_space(text) from public;
revoke all on function public.orbit2_push(uuid, text, jsonb) from public;
revoke all on function public.orbit2_pull(uuid, text, bigint, int) from public;
revoke all on function public.orbit2_make_code(uuid, text) from public;
revoke all on function public.orbit2_redeem_code(text) from public;
revoke all on function public.orbit2_delete_space(uuid, text) from public;
grant execute on function public.orbit2_create_space(text) to anon, authenticated;
grant execute on function public.orbit2_push(uuid, text, jsonb) to anon, authenticated;
grant execute on function public.orbit2_pull(uuid, text, bigint, int) to anon, authenticated;
grant execute on function public.orbit2_make_code(uuid, text) to anon, authenticated;
grant execute on function public.orbit2_redeem_code(text) to anon, authenticated;
grant execute on function public.orbit2_delete_space(uuid, text) to anon, authenticated;
