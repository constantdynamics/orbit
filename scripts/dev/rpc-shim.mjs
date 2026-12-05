#!/usr/bin/env node
// DEV ONLY — never shipped, never pointed at the real Supabase project.
//
// A tiny PostgREST-compatible RPC server for local integration tests of the orbit2 sync:
//
//   node scripts/dev/rpc-shim.mjs --db orbit_sql_test --port 54400 [--host 127.0.0.1] [--role anon]
//
//   POST /rest/v1/rpc/<fn>   body = JSON object of named arguments, e.g. {"p_space": "…", "p_auth": "…"}
//     → calls public.<fn>(p_space => …, p_auth => …) in the target database, as role `anon`
//     → 200 + the function's JSON result
//     → on a database error: {code, message, details, hint} with PostgREST's status mapping
//        (28xxx → 403, 42501 → 401, 42883 → 404, P0001/22023/OR429/OR413/… → 400, 57014 → 500, …)
//     → unknown function / argument names that match no function: 404 {code: "PGRST202", …}
//   OPTIONS *                → 204 with permissive CORS headers (browser pages may call the shim)
//   apikey / Authorization headers are accepted and ignored.
//
// Connection: PGHOST (default /home/postgres/pgtest), PGPORT (54329), PGUSER (postgres). The shim runs `psql`
// per request. Values are never concatenated into SQL: the request body is written to a private temp file, loaded
// into a psql variable (`\set body \`cat file\``), quoted by psql (`:'body'`), stored in a session setting and
// unpacked inside SQL with `$1 ->> 'p_x'` parameters of a dynamic EXECUTE … USING. The function name is checked
// against an identifier regex and quoted with %I.
//
// Like PostgREST on Supabase, the function's own `statement_timeout` setting is applied before the call (PostgREST
// does this for function-level settings); functions without one get the anon role's 3 s.

import http from "node:http";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function parseArgs(argv) {
  const out = { db: "", port: 54400, host: "127.0.0.1", role: "anon", timeout: "3s" };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    if (a === "--db") { out.db = v; i++; }
    else if (a === "--port") { out.port = Number(v); i++; }
    else if (a === "--host") { out.host = v; i++; }
    else if (a === "--role") { out.role = v; i++; }
    else if (a === "--default-timeout") { out.timeout = v; i++; }
    else if (a === "-h" || a === "--help") { out.help = true; }
    else throw new Error(`unknown argument ${a}`);
  }
  return out;
}

const opts = parseArgs(process.argv);
const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
if (opts.help || !opts.db) {
  console.log("usage: node scripts/dev/rpc-shim.mjs --db <database> --port <port> [--host 127.0.0.1] [--role anon]");
  process.exit(opts.help ? 0 : 2);
}
if (!IDENT.test(opts.db) || !IDENT.test(opts.role) || !Number.isInteger(opts.port) || !/^\d+(ms|s|min)?$/.test(opts.timeout)) {
  console.error("rpc-shim: --db and --role must be plain identifiers, --port an integer");
  process.exit(2);
}

const PG = {
  host: process.env.PGHOST || "/home/postgres/pgtest",
  port: process.env.PGPORT || "54329",
  user: process.env.PGUSER || "postgres",
};
const MAX_BODY = 8 * 1024 * 1024;

// One psql session per call. Everything value-like reaches SQL only through psql's own quoting (:'var').
const SCRIPT = String.raw`
\set ON_ERROR_STOP 1
\set body ` + "`cat :'bodyfile'`" + String.raw`
select set_config('rpcshim.body', :'body', false), set_config('rpcshim.fn', :'fn', false) \g /dev/null
select set_config('rpcshim.out', '', false) \g /dev/null
select set_config('statement_timeout', coalesce(
  (select substr(c, length('statement_timeout=') + 1)
     from pg_proc p, unnest(p.proconfig) c
    where p.pronamespace = 'public'::regnamespace and p.proname = current_setting('rpcshim.fn')
      and c like 'statement_timeout=%' limit 1), :'deftimeout'), false) \g /dev/null
set role :"role";
do $shim$
declare
  v_fn   text := current_setting('rpcshim.fn');
  v_body jsonb := current_setting('rpcshim.body')::jsonb;
  v_keys text[] := array(select jsonb_object_keys(v_body));
  v_oid  oid;
  v_n    int;
  v_sql  text;
  v_res  json;
  v_code text; v_msg text; v_det text; v_hint text;
begin
  select count(*), min(p.oid) into v_n, v_oid
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = v_fn and p.prokind = 'f'
     and p.proargmodes is null and (p.pronargs = 0 or p.proargnames is not null)
     and coalesce(p.proargnames[1:p.pronargs], '{}') @> v_keys                    -- every key is a parameter
     and v_keys @> coalesce(p.proargnames[1:p.pronargs - p.pronargdefaults], '{}'); -- every required one is given
  if v_n <> 1 then
    perform set_config('rpcshim.out', json_build_object('status', case when v_n = 0 then 404 else 300 end,
      'body', json_build_object(
        'code', case when v_n = 0 then 'PGRST202' else 'PGRST203' end,
        'message', format('Could not find the function public.%s(%s) in the schema cache', v_fn,
                          array_to_string(array(select unnest(v_keys) order by 1), ', ')),
        'details', null, 'hint', null))::text, false);
    return;
  end if;
  select format('select to_json(public.%I(%s))', v_fn, coalesce(string_agg(
           case when t.typname in ('json', 'jsonb')
                then format('%I => nullif($1 -> %L, ''null''::jsonb)::%s', a.name, a.name, format_type(a.typ, null))
                else format('%I => ($1 ->> %L)::%s', a.name, a.name, format_type(a.typ, null)) end, ', '), ''))
    into v_sql
    from pg_proc p,
         unnest(coalesce(p.proargnames[1:p.pronargs], '{}'), p.proargtypes::oid[]) as a(name, typ)
         join pg_type t on t.oid = a.typ
   where p.oid = v_oid and a.name = any (v_keys);
  begin
    execute v_sql into v_res using v_body;
    perform set_config('rpcshim.out', json_build_object('status', 200, 'body', v_res)::text, false);
  exception when others or query_canceled then
    get stacked diagnostics v_code = returned_sqlstate, v_msg = message_text,
                            v_det = pg_exception_detail, v_hint = pg_exception_hint;
    perform set_config('rpcshim.out', json_build_object('status', 0, 'body', json_build_object(
      'code', v_code, 'message', v_msg, 'details', nullif(v_det, ''), 'hint', nullif(v_hint, '')))::text, false);
  end;
end
$shim$;
reset role;
select current_setting('rpcshim.out');
`;

// PostgREST's SQLSTATE → HTTP status table (https://docs.postgrest.org/en/stable/references/errors.html).
function httpStatus(code) {
  const c = String(code || "");
  const exact = { "23503": 409, "23505": 409, "25006": 405, "53400": 500, P0001: 400, "42883": 404, "42P01": 404,
    "42P17": 500, "42501": opts.role === "anon" ? 401 : 403 };
  if (exact[c]) return exact[c];
  const p2 = c.slice(0, 2);
  const byClass = { "08": 503, "09": 500, "0L": 403, "0P": 403, "25": 500, "28": 403, "2D": 500, "38": 500,
    "39": 500, "3B": 500, "40": 500, "53": 503, "54": 500, "55": 500, "57": 500, "58": 500, F0: 500, HV: 500,
    P0: 500, XX: 500 };
  return byClass[p2] ?? 400;
}

function callFunction(fn, body) {
  return new Promise((resolve) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rpc-shim-"));
    const file = path.join(dir, "body.json");
    fs.writeFileSync(file, JSON.stringify(body), { mode: 0o600 });
    if (!/^[A-Za-z0-9._/-]+$/.test(file)) throw new Error("unsafe temp path");
    const child = spawn("psql", [
      "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1",
      "-h", PG.host, "-p", PG.port, "-U", PG.user, "-d", opts.db,
      "-v", `bodyfile=${file}`, "-v", `fn=${fn}`, "-v", `role=${opts.role}`, "-v", `deftimeout=${opts.timeout}`,
    ], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("close", (status) => {
      fs.rmSync(dir, { recursive: true, force: true });
      if (status !== 0) {
        resolve({ status: 500, body: { code: "PGRSTX00", message: "rpc-shim: psql failed", details: err.trim().slice(0, 500), hint: null } });
        return;
      }
      try {
        const res = JSON.parse(out.trim());
        resolve(res.status === 0 ? { status: httpStatus(res.body.code), body: res.body } : res);
      } catch {
        resolve({ status: 500, body: { code: "PGRSTX00", message: "rpc-shim: bad psql output", details: null, hint: null } });
      }
    });
    child.stdin.end(SCRIPT);
  });
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Expose-Headers": "Content-Range, Content-Location",
  "Access-Control-Max-Age": "86400",
};

function send(res, status, body) {
  const data = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, { ...CORS, ...(data ? { "Content-Type": "application/json; charset=utf-8" } : {}) });
  res.end(data);
}

const server = http.createServer((req, res) => {
  const started = Date.now();
  const url = new URL(req.url || "/", "http://shim");
  const log = (status, fn) => console.error(`${new Date().toISOString()} ${req.method} ${url.pathname} ${fn ?? "-"} ${status} ${Date.now() - started}ms`);

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      ...CORS,
      "Access-Control-Allow-Headers": req.headers["access-control-request-headers"]
        || "apikey, authorization, content-type, prefer, accept-profile, content-profile, x-client-info",
    });
    res.end();
    log(204);
    return;
  }
  const m = /^\/rest\/v1\/rpc\/([^/]+)$/.exec(url.pathname);
  if (!m) {
    if (req.method === "GET" && url.pathname === "/") { send(res, 200, { shim: "orbit rpc-shim", db: opts.db }); log(200); return; }
    send(res, 404, { code: "PGRST125", message: "Invalid path specified in request URL", details: null, hint: null });
    log(404);
    return;
  }
  const fn = decodeURIComponent(m[1]);
  if (req.method !== "POST") {
    send(res, 405, { code: "PGRST101", message: "rpc-shim only supports POST for functions", details: null, hint: null });
    log(405, fn);
    return;
  }
  if (!IDENT.test(fn)) {
    send(res, 404, { code: "PGRST202", message: `Could not find the function public.${fn} in the schema cache`, details: null, hint: null });
    log(404, fn);
    return;
  }
  const chunks = [];
  let size = 0;
  req.on("data", (c) => {
    size += c.length;
    if (size > MAX_BODY) { req.destroy(); return; }
    chunks.push(c);
  });
  req.on("end", async () => {
    const text = Buffer.concat(chunks).toString("utf8");
    let body;
    try {
      body = text.trim() === "" ? {} : JSON.parse(text);
    } catch {
      send(res, 400, { code: "PGRST102", message: "Empty or invalid json", details: null, hint: null });
      log(400, fn);
      return;
    }
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      send(res, 400, { code: "PGRST102", message: "Expected a JSON object of named arguments", details: null, hint: null });
      log(400, fn);
      return;
    }
    const r = await callFunction(fn, body);
    send(res, r.status, r.body);
    log(r.status, fn);
  });
});

server.listen(opts.port, opts.host, () => {
  console.error(`rpc-shim: http://${opts.host}:${opts.port}/rest/v1/rpc/<fn> → database ${opts.db} as role ${opts.role} (DEV ONLY)`);
});
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => server.close(() => process.exit(0)));
