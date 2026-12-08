-- Orbit 2.2 "Opruimen": rate limits for the orbit-tidy Edge Function (supabase/functions/orbit-tidy).
--
-- The Edge Function tidies a spoken or typed note with Claude. Only paired devices may use it: the function first
-- checks the space with public.orbit2_check(space, auth) (anon key, unchanged), then calls
-- public.orbit2_tidy_bump(space, auth) below with the SERVICE ROLE key. This function is NOT executable by anon or
-- authenticated: a client cannot spend (or reset) the limits itself. It checks the space again and counts the call
-- in three fixed windows, all with orbit2.rate_bump (OR429 when over a cap; the whole call is rolled back then, so a
-- rejected call does not count):
--
--   tidy_per_hour_space   20    per space per hour
--   tidy_per_day_space   100    per space per day (UTC)
--   tidy_per_day_total   400    over all spaces per day (UTC): caps the Anthropic bill
--
-- The note text never reaches the database: only the counters change.
-- Depends on 20261204000000_orbit2_e2e_sync.sql (orbit2.check_auth, orbit2.rate_bump, orbit2.lim, orbit2.limits).
-- Safe to re-run. Do not apply it to the remote project from an agent (see supabase/README-orbit2.md).

insert into orbit2.limits (name, value) values
  ('tidy_per_hour_space',  20),
  ('tidy_per_day_space',  100),
  ('tidy_per_day_total',  400)
on conflict (name) do nothing;

-- orbit2_tidy_bump(p_space, p_auth) → {ok: true}. 28000 bad space/auth · OR429 over a limit.
create or replace function public.orbit2_tidy_bump(p_space uuid, p_auth text)
returns json language plpgsql security definer set search_path = '' set statement_timeout = '15s' as $$
begin
  perform orbit2.check_auth(p_space, p_auth);
  perform orbit2.rate_bump('tidy_total', interval '1 day', orbit2.lim('tidy_per_day_total'));
  perform orbit2.rate_bump('tidy_day:' || p_space::text, interval '1 day', orbit2.lim('tidy_per_day_space'));
  perform orbit2.rate_bump('tidy_hour:' || p_space::text, interval '1 hour', orbit2.lim('tidy_per_hour_space'));
  return json_build_object('ok', true);
end $$;

-- Supabase's default privileges grant EXECUTE on new public functions to anon and authenticated: take them back.
revoke all on function public.orbit2_tidy_bump(uuid, text) from public, anon, authenticated;
grant execute on function public.orbit2_tidy_bump(uuid, text) to service_role;
