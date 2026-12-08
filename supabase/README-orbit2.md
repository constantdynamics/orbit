# Orbit v2 sync — server side (schema `orbit2`)

Developer notes for `supabase/migrations/20261204000000_orbit2_e2e_sync.sql`, which implements PROTOCOL v2 §4
(spaces, documents) and §6.3 (pairing relay). The server stores only hashes, opaque keys, plaintext `updated_at`
timestamps and ciphertext. It never sees the master key `M` or document content.

- Tables live in the private schema `orbit2`. It is not exposed through PostgREST, RLS is on with no policies, and
  `anon`/`authenticated` have no schema or table privileges.
- Clients call 13 functions in `public` through PostgREST RPC (`POST /rest/v1/rpc/<fn>`) with the anon key. Each one
  is `security definer`, `language plpgsql`, `set search_path = ''`, `set statement_timeout = '15s'`, returns
  `json`, is revoked from `public` and granted `execute` to `anon, authenticated`.
- The migration starts by dropping the v1 draft (`orbit2_make_code`, `orbit2_redeem_code`, the old
  push/pull/create/delete signatures with `p_secret`, `orbit2.check_key`, `orbit2.pair_codes`, the old-shape
  `orbit2.docs`/`orbit2.spaces` and `orbit2.rev_seq`). Running it again is safe and keeps data.
- **Do not apply it to the remote project from an agent.** The orchestrator applies it after review.

## Error contract

Clients map the SQLSTATE in the PostgREST error body (`{code, message, details, hint}`) and never show `message`.

| SQLSTATE   | Meaning                                                        | HTTP via PostgREST |
|------------|----------------------------------------------------------------|--------------------|
| `28000`    | unknown space, wrong auth, or malformed/missing `p_auth`/`p_space` | 403            |
| `OR429`    | global rate limit, too many active pairings, no free lookup     | 400                |
| `OR413`    | push call too large (> 500 items or > 1 MiB `p_docs`)           | 400                |
| `22023`    | malformed parameter (see each function)                         | 400                |
| `PGRST202` | function or argument names unknown (old client, migration missing) | 404             |
| `22P02`    | `p_space` is not a uuid at all (PostgREST casts before the call) | 400               |
| anything else | server error                                                 | 4xx/5xx            |

Status mapping per Supabase "Error Codes" (`28*` → 403, unlisted codes → 400). Custom codes are only ever raised
with `raise sqlstate '…'`; messages are short English diagnostics (`orbit2: …`) and are not part of the contract.

## Encodings checked by the server

| value        | regex / rule                                                  |
|--------------|---------------------------------------------------------------|
| `p_auth`     | `^[A-Za-z0-9_-]{43}$` (base64url of 32 bytes); stored as `sha256(convert_to(p_auth,'UTF8'))` |
| `k`          | `^[A-Za-z0-9_-]{32}$`                                         |
| `updated_at` | `^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$` and a real UTC date-time (`2026-02-30…`, hour 24 and second 60 are rejected) |
| `blob`       | `^1\.[A-Za-z0-9_-]+$`, `length ≤ 65536`                        |
| lookup       | `^[A-HJ-NP-Z2-9]{3}$` (alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`) |
| nonce        | `^[A-Za-z0-9_-]{22}$` (16 bytes)                              |
| msg_a, msg_b | `^[A-Za-z0-9_-]{43}$` (32 bytes)                              |
| tag_b        | `^[A-Za-z0-9_-]{86}$` (64 bytes)                              |
| box          | `^1\.[A-Za-z0-9_-]+$`, `length ≤ 512`                          |

Timestamps are compared with `COLLATE "C"` (byte order), so the database collation never matters.

## Functions (signatures and return shapes as implemented)

### Spaces and documents

`orbit2_create_space(p_auth text) → {"space": "<uuid>"}`
- `p_auth` malformed ⇒ `22023`; same `p_auth` already registered ⇒ `22023`. Rate limit 30/hour (all callers) ⇒
  `OR429`. The uuid is canonical lowercase.
- Lazy cleanup, at most 100 spaces per call: spaces with `doc_count = 0` created more than 1 day ago, and spaces with
  `last_seen_at` older than 400 days. Rows locked by a running call are skipped.

`orbit2_check(p_space uuid, p_auth text) → {"docs": int, "bytes": int, "rev": int}`
- Validates credentials (`28000`) and returns the space counters. Does not touch `last_seen_at`.

`orbit2_push(p_space uuid, p_auth text, p_docs jsonb) → {"results": ["ok"|"stale"|"invalid"|"clock"|"quota", …], "rev": int}`
- Order of checks: auth (`28000`); `p_docs` not a JSON array ⇒ `22023`; more than 500 items or
  `octet_length(p_docs::text) > 1 MiB` ⇒ `OR413` (jsonb text adds a space after `:` and `,`, so it is slightly
  longer than compact JSON; the client batches at ≤ 512 KB).
- Then `update orbit2.spaces … where id = p_space` takes the space row lock until commit. Within a space, commit order
  equals rev order, so a pull cursor never skips a late-committing lower rev.
- Per item, in input order, `results[i]` is exactly one of:
  - `invalid`: not an object, or `k`/`updated_at`/`blob` missing, not a string, or failing the rules above;
  - `clock`: `updated_at > now() + 5 minutes`;
  - `ok`: inserted, updated, or the stored copy has the same `updated_at` (no-op; the stored blob stays);
  - `stale`: the stored copy has a strictly newer `updated_at` (`COLLATE "C"`);
  - `quota`: an insert would exceed 20 000 docs or 16 MiB of storage for the space, or 128 MiB of storage in total;
    or an update would grow the storage past one of the storage caps. Updates that do not grow are always allowed.
    Storage = blob characters + docs × `doc_overhead_bytes` (320), so tiny docs cannot slip past the caps.
- Applied items (inserted or updated rows) get revs `base+1, base+2, …` in input order. No-ops and rejected items
  take no rev, so revs have no gaps. The returned `rev` is the space's rev after the call, which is the highest rev
  in the space. Duplicate keys inside one batch are processed sequentially.
- Maintains `spaces.doc_count`, `spaces.bytes` (sum of `length(blob)`), `totals.bytes` and `totals.docs`. Always
  updates `last_seen_at`.

`orbit2_pull(p_space uuid, p_auth text, p_since bigint, p_limit int default 500) → {"docs": [{"k", "updated_at", "blob", "rev"}], "rev": int, "more": bool}`
- `p_since` null or negative ⇒ `22023`. `p_limit` null ⇒ 500, clamped to 1..500.
- Rows with `rev > p_since` in rev order. A page stops after about 1 MiB of blob text: it includes rows while the
  running sum is at most 1 MiB, and always at least one row. `rev` is the last returned rev, or `p_since` when the
  page is empty. `more` is true when rows with a higher rev exist.
- Updates `last_seen_at` when it is older than 1 hour. It is only used by the 400-day cleanup, and this saves a
  write per 45-second poll.

`orbit2_delete_space(p_space uuid, p_auth text) → {"ok": true}`
- Cascades to docs and pairings and subtracts the space's bytes from `totals`. A second call gives `28000`.

### Pairing relay (PROTOCOL §6.3)

States: `open → joined → delivered → fetched`; side exits `rejected`, `superseded`, `closed`. A row is expired when
`expires_at <= now()` and is then reported as `{"state":"gone"}`. `expires_in` (whole seconds, rounded up, ≥ 0,
server clock) is included whenever a live row is reported. Lifetime is 10 minutes from open. `join` and `deliver`
set `expires_at = least(greatest(expires_at, now() + 3 min), created_at + 15 min)`.

A (authenticated, every statement also filters `space_id = p_space`):

`orbit2_pair_open(p_space uuid, p_auth text, p_nonce text, p_msg_a text) → {"lookup": "ABC", "expires_in": 600}`
- Order: auth; params (`22023`); rate limit 60/hour (`OR429`); purge rows with `expires_at < now() - 5 min`; mark
  this space's active rows (open/joined/delivered, unexpired) `superseded`. If 100 or more active rows exist
  globally ⇒ `OR429`. Then it allocates a random free lookup (≤ 50 tries, else `OR429`) and inserts state `open`.
  "Free" means that no row with that lookup exists, including terminal rows that are not yet purged.

`orbit2_pair_poll(p_space uuid, p_auth text, p_lookup text) → {"state", "expires_in"}`, plus `"msg_b"` and `"tag_b"`
only in state `joined`. Unknown, expired or another space's lookup ⇒ `{"state":"gone"}`.

`orbit2_pair_deliver(p_space uuid, p_auth text, p_lookup text, p_msg_b text, p_box text) → {"state":"delivered"|"fetched", "expires_in"} | {"state":"gone"}`
- From `joined` with matching `msg_b`, it stores the box and sets the state to `delivered`. A retry with the same
  `msg_b` and box returns the current `delivered`/`fetched`. Any other case ⇒ `gone`.

`orbit2_pair_reject(p_space uuid, p_auth text, p_lookup text, p_msg_b text) → {"state":"rejected", "expires_in"} | {"state":"gone"}`
- From `joined` with matching `msg_b`, it sets the state to `rejected`. It is idempotent. Any other case ⇒ `gone`.

`orbit2_pair_close(p_space uuid, p_auth text, p_lookup text) → {"state", "expires_in"} | {"state":"gone"}`
- An active row (open/joined/delivered) of this space becomes `closed`. Any other live row of this space keeps and
  reports its state (`closed`, `fetched`, `rejected`, `superseded`). Closing after `fetched` therefore never breaks
  B's repeatable fetch. Expired, unknown or another space's row ⇒ `gone`.

B (anonymous):

`orbit2_pair_peek(p_lookup text) → {"state":"open", "nonce", "msg_a", "expires_in"} | {"state":"gone"}`
- Purges expired rows. Only rows in state `open` that have not expired are shown. Peek consumes nothing.
- Rate limits: a call that finds no such row counts against the global `pair_lookup` bucket (300 per 10 minutes,
  guarding the 32 768 lookups against enumeration); a call that finds one counts only against that row's own
  `tries` (20). A flood of misses therefore never blocks a device that has the right code.

`orbit2_pair_join(p_lookup text, p_nonce text, p_msg_b text, p_tag_b text) → {"state", "expires_in"} | {"state":"gone"}`
- Rate-limited like peek: misses (`gone`) in the global bucket, hits against the row's `tries`. An atomic update on
  `lookup + nonce + state = 'open' + not expired` sets the state to `joined` (with the extension).
- If no row was updated but the same lookup + nonce already holds the same `msg_b` and `tag_b` in state
  `joined | delivered | fetched | rejected`, that state is returned (idempotent retry). Anything else ⇒ `gone`.
  B never sees `superseded`/`closed`; those are `gone` to B.

`orbit2_pair_fetch(p_lookup text, p_msg_b text) → {"state":"fetched", "box", "expires_in"} | {"state":"joined"|"rejected", "expires_in"} | {"state":"gone"}`
- A row with that lookup and `msg_b` in state `delivered`/`fetched` becomes `fetched` and returns the box. This can
  be repeated until expiry. The call never deletes, is not rate-limited and does not extend the expiry.

Malformed relay parameters (see the encoding table) ⇒ `22023`. They are checked before the rate-limit counter, so
they do not use up the budget.

## Limits

Defaults live in `orbit2.limits` (name → value) so an operator or the SQL tests can change them without
redeploying. Rate limits are global fixed windows in `orbit2.counters` (`date_bin` from 2000-01-01 UTC). A rejected
call rolls back its own increment, so a counter stops at its cap. Per-IP limiting is OUT (PROTOCOL §4).

| name                     | default      | meaning |
|--------------------------|--------------|---------|
| `create_space_per_hour`  | 30           | `orbit2_create_space`, all callers |
| `pair_open_per_hour`     | 60           | `orbit2_pair_open`, all callers |
| `pair_lookup_per_10min`  | 300          | `orbit2_pair_peek` + `orbit2_pair_join` calls that find no row |
| `pair_tries_per_lookup`  | 20           | `orbit2_pair_peek` + `orbit2_pair_join` calls that find one pairing row |
| `active_pairings`        | 100          | rows in open/joined/delivered that have not expired, all spaces |
| `space_max_docs`         | 20 000       | documents per space |
| `space_max_bytes`        | 16 777 216   | storage per space (16 MiB) |
| `total_max_bytes`        | 134 217 728  | storage over all spaces (128 MiB) |
| `doc_overhead_bytes`     | 320          | storage charged per stored doc on top of its blob characters |
| `push_max_items`         | 500          | items per push |
| `push_max_bytes`         | 1 048 576    | `octet_length(p_docs::text)` per push |
| `pull_max_rows`          | 500          | upper clamp of `p_limit` |
| `pull_max_bytes`         | 1 048 576    | blob characters per pull page (at least one row) |
| `cleanup_max_rows`       | 100          | spaces removed per `create_space` call |

Storage limits deviate from PROTOCOL §4 (200 000 docs, 100 MB per space, 400 MB in total, blob characters only).
The project is a shared FREE-plan database (500 MB, other apps live in it); once it is full, Supabase makes the WHOLE
project read-only. A stored row takes about 235-265 bytes on disk besides its blob (heap tuple, primary key and
`(space_id, rev)` index entries, measured on PG16), and large blobs about 1.05× their length. Counting blob characters
only let an anonymous caller fill the database with tiny docs. The storage caps are far below the headroom and one
space can hold at most 1/8 of the total. A legitimate space stays well under them: the whole local db is one
localStorage value of a few MB.

Fixed in code: clock skew 5 minutes, blob ≤ 65 536 chars, box ≤ 512 chars, pairing lifetime 10 minutes plus the
3-minute extension capped at 15 minutes, purge 5 minutes after expiry, 50 lookup tries.

Concurrency notes:
- Pushes to the same space serialise on the space row.
- All pushes that change bytes also update the single `orbit2.totals` row as their last statement, so that lock is
  held only until commit.
- The global cap check reads `totals` at the start of a push without locking it. Concurrent pushes from different
  spaces can therefore overshoot the global cap by at most their own batches. The per-space caps are exact.
- The active-pairing cap check runs after the `pair_open` rate-limit upsert, which serialises concurrent opens
  within a window.

## Operator playbook (abuse)

Everything here runs in the Supabase SQL editor (role `postgres`); API roles cannot execute these functions.

- **Global storage full** (every device's push of a new doc answers `quota`, "De cloudopslag van deze koppeling is
  vol."): list the spaces that use the most storage and delete the abusive ones. Deleting only removes ciphertext;
  the devices of a deleted space see "Deze koppeling werkt niet meer" and can pair again.
  ```sql
  select * from orbit2.admin_spaces(20);           -- space, docs, bytes, storage, created_at, last_seen_at
  select orbit2.admin_delete_space('<space uuid>'); -- {"deleted": true, "docs": n, "bytes": n}; keeps totals exact
  ```
- **create_space flood** (new pairings and "Maak een nieuwe sleutel" answer "Even te veel pogingen"): the 30/hour limit
  is global by design (no per-IP limits). Accepted risk: syncing of existing spaces is never affected. During an
  attack raise it temporarily, and lower it again afterwards:
  `update orbit2.limits set value = 300 where name = 'create_space_per_hour';`
- **Lookup flood**: misses of `pair_peek`/`pair_join` fill the global `pair_lookup` bucket, but a device that has the
  right code is never blocked by it (hits count per pairing row).

## Platform facts (checked against Supabase docs and the project, read-only)

- **Function-level `statement_timeout`**: Supabase docs, "Timeouts"
  (https://supabase.com/docs/guides/database/postgres/timeouts), section "Function level", says it "works with the
  Database REST API". Default role timeouts are `anon` 3 s and `authenticated` 8 s. A read-only `pg_roles` query on
  project wmdopfocqufsquzvemka confirms `anon statement_timeout=3s`, `authenticated 8s`, `authenticator 8s` plus
  `lock_timeout=8s` and `session_preload_libraries=supautils, safeupdate`. (safeupdate rejects UPDATE/DELETE without
  WHERE; every statement here has one.)
  - Plain Postgres does NOT extend a running statement's timer from a function's `SET` clause. A local probe
    (`set statement_timeout='1s'` then calling a function with `set statement_timeout='15s'` that sleeps 2 s) is
    cancelled after 1 s.
  - It works through PostgREST because PostgREST reads the function's settings and applies them with `set_config`
    before the call. The shim emulates that.
  - Only the orchestrator's live test against the real project can confirm it end to end. If it does not hold,
    calls are capped at 3 s (anon), which is enough for ≤ 512 KB pushes in practice.
- **Error mapping**: Supabase docs, "Error Codes"
  (https://supabase.com/docs/guides/api/rest/postgrest-error-codes): `28*` → 403, `P0001` → 400, `42883` → 404,
  `42501` → 401 (anon) / 403, unlisted codes such as `OR429`, `OR413` and `22023` → 400. The body is
  `{code, message, details, hint}`. `PGRST202` → 404 for a stale or unknown function signature.
- **Private schema + definer functions in `public`**: Supabase docs, "Securing your API"
  (https://supabase.com/docs/guides/api/securing-your-api: grants decide reachability, functions need `EXECUTE`,
  review `SECURITY DEFINER`). Also "Foreign Data Wrappers" → Security
  (https://supabase.com/docs/guides/database/extensions/wrappers/overview): keep objects in a non-exposed schema and
  expose them through a `security definer set search_path = ''` function in `public` with `EXECUTE` limited to the
  intended roles. "Using Custom Schemas": a schema is only reachable over the API once it is added to "Exposed
  schemas" and granted, and `orbit2` is neither.
  - The project's default ACLs (read-only `pg_default_acl` query) auto-grant `EXECUTE` on new `public` functions to
    `anon`/`authenticated`/`service_role` and table privileges in `public`. Nothing is auto-granted in `orbit2`. The
    migration revokes `orbit2` from `public, anon, authenticated` anyway. The SQL tests recreate these Supabase
    default privileges locally.
- **gen_random_uuid / sha256**: on the project (Postgres 17.6) `gen_random_uuid()` and `sha256(bytea)` exist in
  `pg_catalog` (read-only `pg_proc` query), so they resolve with `search_path = ''`. `date_bin` (PG ≥ 14) and
  `make_timestamptz` are core too. No extension is needed.

## Opruimen: `orbit2_tidy_bump` and the `orbit-tidy` Edge Function (Orbit 2.2)

Orbit 2.2 can tidy a spoken or typed note with Claude (punctuation, sentences, and a suggestion: note, task or
appointment). The Anthropic key lives only in the Edge Function, never in the app. The contract the app relies on is
in `docs/TEP.md` ("Opruimen met Claude"); the function is `supabase/functions/orbit-tidy/index.ts`.

- Migration `20261208000000_orbit2_tidy.sql` adds the limits `tidy_per_hour_space` 20, `tidy_per_day_space` 100 and
  `tidy_per_day_total` 400 (UTC windows, `orbit2.rate_bump`), and `public.orbit2_tidy_bump(p_space uuid, p_auth text)
  → {ok: true}`. That function is granted to `service_role` only, so a client cannot spend or reset the limits.
  Errors: `28000` for a bad space or auth, `OR429` over a limit. It depends on the e2e migration and is safe to re-run.
- Per request, the function runs `orbit2_check` (anon key), then `orbit2_tidy_bump` (service role key), then one
  Claude call (`claude-opus-5-5`, structured JSON output, low effort, server-side fallback). It answers:
  - `401 auth`: not a paired device;
  - `429 rate`: over a limit;
  - `422 refusal`;
  - `503 unavailable`: no key, or the migration is missing (`PGRST202`);
  - `502 failed`.

  On `503` the app saves the note as-is. The note text is not stored or logged.
- Secrets: `ANTHROPIC_API_KEY` must be set by the owner. Supabase provides `SUPABASE_URL`, `SUPABASE_ANON_KEY` and
  `SUPABASE_SERVICE_ROLE_KEY` to every function.
- The function relies on the default `verify_jwt` with the project's (legacy JWT) anon key in `Authorization`. The
  space and auth check inside the function is the real gate.
- Deploy, by the orchestrator after review, never from an agent:
  1. Apply `20261208000000_orbit2_tidy.sql` (after the e2e migration).
  2. The owner runs `supabase secrets set ANTHROPIC_API_KEY=…`.
  3. Run `supabase functions deploy orbit-tidy`.

  Until all three are done, "Opruimen" falls back to saving the note unchanged with a short hint.
- Raise or lower the caps in the SQL editor, e.g. `update orbit2.limits set value = 800 where name = 'tidy_per_day_total';`.

## Running the SQL tests (local Postgres only)

```sh
supabase/tests/run-orbit2-tests.sh            # database orbit_sql_test (dropped and recreated)
# env: ORBIT_TEST_DB, PGHOST (/home/postgres/pgtest), PGPORT (54329), PGUSER (postgres, superuser)
```

The runner:
1. Creates the database with an ICU `en-US` default collation, so the `COLLATE "C"` tests are meaningful.
2. Adds Supabase-like default privileges.
3. Applies the old draft (`supabase/tests/fixtures/old_20261203000000_orbit2_sync.sql`), then the new migration
   twice.
4. Installs `dblink` and runs `supabase/tests/orbit2_e2e_test.sql`. Every check is an `ASSERT`, and psql stops at the
   first failure with a non-zero exit. A run ends with `ALL ORBIT2 SQL TESTS PASSED` (about 1 s).

Sections:
- 0: migration shape.
- 1: privileges.
- 2: create/check/delete.
- 3: `28000` on every authenticated function.
- 4: per-item push validation, `OR413`, `22023`.
- 5: last-writer-wins incl. ties and the `.000Z`/`.000z` trap.
- 6: quotas, using caps lowered in `orbit2.limits`.
- 7: pull paging, byte cap and `more`.
- 8: concurrency.
- 9: rate limits, active-pairing cap and lookup exhaustion.
- 10–11: the relay state machine, including cross-space attempts, wrong nonce/msg_b/box, idempotent retries,
  supersede, close, reject, expiry by shifting `expires_at`, extension and purge.
- 12: `set role anon` (functions yes, tables no).
- 13: lazy cleanup.

**Concurrency proof (section 8)** uses two real extra sessions through `dblink`:
1. Session A runs `begin; select orbit2_push(S, …2 docs…)` and leaves its transaction open.
2. Session B runs `dblink_send_query(orbit2_push(S, …2 docs…))`. The test polls `pg_stat_activity` until B's backend
   shows `wait_event_type = 'Lock'`.
3. A pull from the main session meanwhile returns `{"docs":[],"rev":0}`.
4. After A commits, B returns `rev 4`, and the pull shows A's docs at revs 1–2 and B's at 3–4.
5. A push from B to another space runs while A is still open.

A mutation check showed the test catches a missing row lock. When push reads the space row without the up-front
`update`, B no longer waits and the section fails.

## RPC shim for local integration tests (dev only)

`scripts/dev/rpc-shim.mjs` is a tiny PostgREST-compatible server. It is never shipped, and it must never point at
the remote project.

```sh
export PATH=/opt/node24/bin:$PATH
supabase/tests/run-orbit2-tests.sh                                  # or apply the migration to your own local DB
node scripts/dev/rpc-shim.mjs --db orbit_sql_test --port 54400 &    # options: --host 127.0.0.1 --role anon
scripts/dev/rpc-shim-smoke.sh http://127.0.0.1:54400                # curl smoke test
# client config: URL http://127.0.0.1:54400, any anon key (apikey/Authorization are ignored)
```

- `POST /rest/v1/rpc/<fn>` with a JSON object of named args calls `public.<fn>(p_x => …)` as role `anon`.
  - The call runs in its own transaction, which is rolled back on error.
  - Success ⇒ 200 with the function's JSON (re-serialised compactly).
  - Error ⇒ `{code, message, details, hint}` with PostgREST's status table (`28000` → 403, `42501` → 401,
    `57014` → 500, other codes → 400).
  - Unknown function or argument names ⇒ 404 `PGRST202`. A body that is not a JSON object ⇒ 400 `PGRST102`.
- `OPTIONS` ⇒ 204 with permissive CORS headers, and every response has `Access-Control-Allow-Origin: *`.
- Safe quoting: the body is written to a private temp file and loaded into a psql variable (``\set body `cat :'bodyfile'` ``).
  psql quotes it (`:'body'`), and SQL unpacks it with `EXECUTE … USING $1` (`$1 ->> 'p_x'`). The function name must
  match an identifier regex and is quoted with `%I`. No value is concatenated into SQL. A test value of
  `x'); drop table orbit2.docs; --$$ :'body' \`id\`` returned `28000` and the table survived.
- A function's own `statement_timeout` is applied before the call, as PostgREST does. Other functions get the anon
  role's 3 s (`--default-timeout`).
- One `psql` per request: about 50–90 ms per call, fine for tests. It logs one line per request (method, path,
  status, ms) and never logs bodies.

Smoke test run (2026-12-05, against `orbit_shim_test`). All checks passed:
- create_space 200
- check 200
- push `["ok","invalid"]`
- pull and pull with default limit
- wrong auth 403 `28000`
- `p_docs` object 400 `22023`
- peek `ABI` 400 `22023`
- peek `ZZZ` `{"state":"gone"}`
- old `orbit2_make_code` and old `p_secret` names 404 `PGRST202`
- bad uuid 400 `22P02`
- bad JSON 400 `PGRST102`
- delete 200
- CORS preflight 204 with `access-control-allow-origin: *`

Also checked by hand:
- 15 × 64 KiB push (984 521-byte body) ⇒ 200, 15 × `ok`.
- 17 × 64 KiB ⇒ 400 `OR413`.
- A function with `statement_timeout=15s` sleeping 4 s ⇒ 200; one with 1 s sleeping 2 s ⇒ 500 `57014`.
- A function without a grant ⇒ 401 `42501`.

## Integration test (client against the real SQL, local only)

`src/sync/__tests__/backend.it.test.ts` drives the real client stack against this schema:
- the rpc transport (`createRpcClient`, through the shim above);
- real WebCrypto and CPace;
- the real sync engine (`createSync`) and the pairing machines (`createInitiator`/`createResponder` over
  `createRelay`).

Every device has its own `MemoryStorage`, store and outbox. The suite is skipped unless `ORBIT_IT_URL` is set, and it
refuses any URL that is not loopback. It also talks to the database directly with `psql` (`ORBIT_IT_DB`, same `PG*`
env as above):
- to corrupt a row;
- to shift `expires_at`;
- to lower `orbit2.limits` (restored in `finally`);
- to scan for plaintext.

Its `beforeAll` empties `orbit2.counters`, so the rate limits start from zero. **Run it only on a throwaway database.**

```sh
export PATH=/opt/node24/bin:$PATH
supabase/tests/setup-orbit2-it-db.sh                                 # orbit_it, dropped and recreated (ORBIT_IT_DB)
node scripts/dev/rpc-shim.mjs --db orbit_it --port 8790 &
ORBIT_IT_URL=http://127.0.0.1:8790 ORBIT_IT_DB=orbit_it npx vitest run src/sync/__tests__/backend.it.test.ts
```

Sections (22 tests, about 27 s on a fresh database):
- **a.** create space, then pair by typed code.
  - Preview counts and list names.
  - Convergence: A's settings are kept, and B's own task arrives on A.
  - `onboarded` stays device-local.
- **b.**
  - Edits both ways, and delete/tombstone.
  - LWW `stale`, which triggers a full pull.
  - `tooLarge`: the content-free deletion keeps the local trash copy.
  - Clock skew with device C (+3 min `ok`, +10 min `clock`).
  - A year-0000 timestamp is re-stamped.
  - A row corrupted with psql is skipped, then repaired by P2.
- **c.**
  - An unpaired initiator creates the space.
  - Wrong PRS: `rejected`, then a new code.
  - Lost join/deliver/fetch responses are retried idempotently.
  - L typo: only a peek, and the row stays open.
  - Supersede.
  - Expiry and purge, by shifting `expires_at`.
  - The responder sees `code-gone` once the server expires the code.
- **f.** Volume and concurrency.
  - 1200 docs: at least 7 push batches of at most 512 KB, and byte-capped pull pages with contiguous revs.
  - Concurrent pushes from two devices while a third polls.
- **g.**
  - Quota.
  - The `create_space` and `pair_open` rate limits.
  - Error classification: `OR413`, `22P02`, `22023`, `PGRST202`, `28000`.
- **e.**
  - No plaintext in `orbit2.*`: titles, notes, settings fragments, master keys and auth keys, raw and in
    base64/base64url.
  - Blob format.
  - `doc_count`/`bytes` invariants.
- **d.**
  - Rotate: the old credentials get `auth`, and re-pairing works.
  - `leave(wipe)` deletes the space, docs and pairings, and keeps local data.

Cross-runtime KAT: run `window.orbitSelfTest()` in Chromium (Playwright) against a static build and save the result
as JSON. Then:

```sh
ORBIT_BROWSER_SELFTEST=/path/to/result.json npx vitest run src/sync/__tests__/selftest.it.test.ts
```

This compares every check (name, value, verdict) with the Node run.

Results on 2026-12-05 (Postgres 16, ICU en-US):
- IT: 22/22 passed on a database freshly made by `setup-orbit2-it-db.sh`.
- Browser self-test (HeadlessChrome, `PAGES_BASE_PATH=/orbit` build): `ok`, 22 checks, all equal to Node.
- Two and three Playwright contexts also paired through the real UI against a shim-pointed build:
  - typed code, and the `#/koppel?c=` link;
  - 0 page errors;
  - the UI titles had 0 plaintext hits in the SQL.
