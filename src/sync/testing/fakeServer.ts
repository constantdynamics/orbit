// In-memory fake of the Orbit sync server (PROTOCOL §4), speaking PostgREST
// over a fetch() function so tests exercise the REAL rpc client
// (createRpcClient) including headers, JSON, error mapping, timeouts and abort.
//
//   const server = new FakeServer();
//   const transport = server.transport();        // createTransport(createRpcClient({url, fetch: server.fetch}))
//   server.now = () => fixedMs;                   // server clock ("clock" result, rate windows, expiry)
//   server.use(async (call, next) => …);          // middleware: gates (deferred), lost responses, rewrites
//
// Semantics implemented exactly as §4: canonical uuid spaces, auth by
// sha256(p_auth) with SQLSTATE 28000, per-space rev bumped by n under the
// (simulated) row lock, item i gets rev base+i, per-item results
// ok|stale|invalid|clock|quota, COLLATE "C" last-writer-wins (JS string order
// on canonical ASCII timestamps), quotas only on inserts and growth (storage =
// blob characters + docs × docOverhead, per space and over all spaces), OR413 for
// >500 items or >1 MB of p_docs, pull paging by rev with p_limit 1..500 and a
// ~1 MB blob cap (≥ 1 row), create_space rate limit (30/h) and lazy cleanup,
// delete_space cascade. Unknown functions or wrong argument names give
// PGRST202 (HTTP 404) like PostgREST.
//
// Extending it (package S3, relay §6.3):
//   server.define("orbit2_pair_open", ["p_space", "p_auth", "p_nonce", "p_msg_a"], async (a) => {
//     const sp = await server.authenticate(a.p_space, a.p_auth);   // 28000 / 22P02 like SQL
//     server.rateLimit("pair_open", 60, 3_600_000);                // OR429
//     if (bad) throw new PgError("22023");
//     …state in your own Map; server.now() for expiry…
//     return { lookup, expires_in };
//   });
//   server.onDeleteSpace((spaceId) => …cascade your pairings…);
import { utf8 } from "../bytes";
import { K_RE, TS_RE, type WireDoc } from "../codec";
import { createRpcClient, createTransport, type RpcClient, type RpcClientOptions, type Transport } from "../transport";

export const FAKE_URL = "https://fake.orbit.test";

/** A SQLSTATE raised by a fake function; becomes a PostgREST error response. */
export class PgError extends Error {
  constructor(
    readonly code: string,
    readonly status: number = statusFor(code),
  ) {
    super(code);
    this.name = "PgError";
  }
}

/** PostgREST's HTTP status for a SQLSTATE (subset). */
export function statusFor(code: string): number {
  if (code === "PGRST202" || code === "42883") return 404;
  if (code.startsWith("28")) return 403;
  if (code === "23505") return 409;
  if (code === "57014") return 500;
  return 400;
}

export type FakeRow = { k: string; updated_at: string; blob: string; rev: number };
export type FakeSpace = {
  id: string;
  secretHash: string;
  rev: number;
  docCount: number;
  bytes: number;
  createdAt: number;
  lastSeenAt: number;
  docs: Map<string, FakeRow>;
};

export type Call = { fn: string; args: Record<string, unknown> };
export type Handler = (args: Record<string, unknown>, call: Call) => unknown | Promise<unknown>;
export type Middleware = (call: Call, next: () => Promise<Response>) => Promise<Response>;

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const AUTH_RE = /^[A-Za-z0-9_-]{43}$/;
const BLOB_RE = /^1\.[A-Za-z0-9_-]+$/;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

async function sha256hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(s)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomUuid(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export class FakeServer {
  readonly spaces = new Map<string, FakeSpace>();
  readonly totals = { bytes: 0, docs: 0 };
  readonly limits = {
    spaceDocs: 20_000,
    /** Storage (blob characters + docs × docOverhead) per space and over all spaces. */
    spaceBytes: 16 * 1024 * 1024,
    totalBytes: 128 * 1024 * 1024,
    docOverhead: 320,
    pushItems: 500,
    pushJson: 1024 * 1024,
    pullBytes: 1024 * 1024,
    createPerHour: 30,
  };
  /** Server clock in ms (override in tests). */
  now: () => number = () => Date.now();
  /** Every call that reached a handler, in order. */
  readonly log: Call[] = [];

  private readonly handlers = new Map<string, { params: string[]; optional: string[]; fn: Handler }>();
  private readonly middleware: Middleware[] = [];
  private readonly deleteHooks: ((spaceId: string) => void)[] = [];
  private readonly counters = new Map<string, { window: number; n: number }>();

  constructor() {
    this.define("orbit2_create_space", ["p_auth"], (a) => this.createSpace(a));
    this.define("orbit2_check", ["p_space", "p_auth"], (a) => this.check(a));
    this.define("orbit2_push", ["p_space", "p_auth", "p_docs"], (a) => this.push(a));
    this.define("orbit2_pull", ["p_space", "p_auth", "p_since", "p_limit"], (a) => this.pull(a), ["p_limit"]);
    this.define("orbit2_delete_space", ["p_space", "p_auth"], (a) => this.deleteSpace(a));
  }

  // ---- extension API ----------------------------------------------------------

  /** Register (or replace) an RPC function. `optional` params have SQL defaults. */
  define(fn: string, params: string[], handler: Handler, optional: string[] = []): void {
    this.handlers.set(fn, { params, optional, fn: handler });
  }

  /** Add a middleware around every call; returns a function that removes it. */
  use(mw: Middleware): () => void {
    this.middleware.push(mw);
    return () => {
      const i = this.middleware.indexOf(mw);
      if (i >= 0) this.middleware.splice(i, 1);
    };
  }

  /** Cascade hook for tables that reference orbit2.spaces (pairings). */
  onDeleteSpace(cb: (spaceId: string) => void): void {
    this.deleteHooks.push(cb);
  }

  /** orbit2.check_auth(p_space, p_auth): 22P02 for a non-uuid, 28000 for unknown space/auth. */
  async authenticate(space: unknown, auth: unknown): Promise<FakeSpace> {
    if (typeof space !== "string" || !UUID_RE.test(space)) throw new PgError("22P02");
    if (typeof auth !== "string" || !AUTH_RE.test(auth)) throw new PgError("28000");
    const sp = this.spaces.get(space.toLowerCase());
    if (!sp || sp.secretHash !== (await sha256hex(auth))) throw new PgError("28000");
    return sp;
  }

  /** Global fixed-window rate limit (orbit2.counters): OR429 when exceeded. */
  rateLimit(bucket: string, max: number, windowMs: number): void {
    const window = Math.floor(this.now() / windowMs) * windowMs;
    const c = this.counters.get(bucket);
    const n = c && c.window === window ? c.n + 1 : 1;
    if (n > max) throw new PgError("OR429");
    this.counters.set(bucket, { window, n });
  }

  /** fetch() implementation for createRpcClient({fetch}). Honours init.signal like real fetch. */
  readonly fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const signal = init.signal ?? undefined;
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const url = new URL(input);
    const m = /^\/rest\/v1\/rpc\/([A-Za-z0-9_]+)$/.exec(url.pathname);
    let args: Record<string, unknown> = {};
    try {
      args = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    } catch {
      return json(400, { code: "PGRST102", message: "Invalid body" });
    }
    const call: Call = { fn: m ? m[1] : url.pathname, args };
    const run = this.middleware.reduceRight<() => Promise<Response>>((next, mw) => () => mw(call, next), () => this.dispatch(call));
    if (!signal) return run();
    return new Promise<Response>((resolve, reject) => {
      const onAbort = () => reject(new DOMException("Aborted", "AbortError"));
      signal.addEventListener("abort", onAbort, { once: true });
      run().then(
        (r) => {
          signal.removeEventListener("abort", onAbort);
          resolve(r);
        },
        (e) => {
          signal.removeEventListener("abort", onAbort);
          reject(e);
        },
      );
    });
  };

  client(opts: Omit<RpcClientOptions, "fetch" | "url"> = {}): RpcClient {
    return createRpcClient({ url: FAKE_URL, fetch: this.fetch, ...opts });
  }

  transport(opts: Omit<RpcClientOptions, "fetch" | "url"> = {}): Transport {
    return createTransport(this.client(opts));
  }

  // ---- test helpers -------------------------------------------------------------

  /** Store a row directly (bypassing validation), bumping the space rev. */
  putRaw(spaceId: string, row: WireDoc): FakeRow {
    const sp = this.spaces.get(spaceId);
    if (!sp) throw new Error("no such space");
    const prev = sp.docs.get(row.k);
    const r: FakeRow = { ...row, rev: ++sp.rev };
    sp.docs.set(row.k, r);
    const delta = row.blob.length - (prev?.blob.length ?? 0);
    sp.bytes += delta;
    this.totals.bytes += delta;
    if (!prev) {
      sp.docCount++;
      this.totals.docs++;
    }
    return r;
  }

  rows(spaceId: string): FakeRow[] {
    return [...(this.spaces.get(spaceId)?.docs.values() ?? [])].sort((a, b) => a.rev - b.rev);
  }

  // ---- dispatch ---------------------------------------------------------------

  private async dispatch(call: Call): Promise<Response> {
    const h = this.handlers.get(call.fn);
    const names = Object.keys(call.args);
    const ok =
      h &&
      names.every((n) => h.params.includes(n)) &&
      h.params.every((p) => names.includes(p) || h.optional.includes(p));
    if (!h || !ok) return json(404, { code: "PGRST202", message: `Could not find the function public.${call.fn}`, details: null, hint: null });
    this.log.push(call);
    try {
      const result = await h.fn(call.args, call);
      return json(200, result === undefined ? null : result);
    } catch (e) {
      if (e instanceof PgError) return json(e.status, { code: e.code, message: "fake error", details: null, hint: null });
      return json(500, { code: "XX000", message: "fake internal error", details: null, hint: null });
    }
  }

  // ---- §4 functions -------------------------------------------------------------

  private cleanup(): void {
    const now = this.now();
    let n = 0;
    for (const sp of [...this.spaces.values()]) {
      if (n >= 100) break;
      if ((sp.docCount === 0 && now - sp.createdAt > DAY) || now - sp.lastSeenAt > 400 * DAY) {
        this.dropSpace(sp);
        n++;
      }
    }
  }

  private dropSpace(sp: FakeSpace): void {
    this.spaces.delete(sp.id);
    this.totals.bytes -= sp.bytes;
    this.totals.docs -= sp.docCount;
    for (const cb of this.deleteHooks) cb(sp.id);
  }

  private async createSpace(a: Record<string, unknown>) {
    if (typeof a.p_auth !== "string" || !AUTH_RE.test(a.p_auth)) throw new PgError("22023");
    this.rateLimit("create_space", this.limits.createPerHour, HOUR);
    this.cleanup();
    const hash = await sha256hex(a.p_auth);
    for (const sp of this.spaces.values()) if (sp.secretHash === hash) throw new PgError("23505");
    const id = randomUuid();
    const now = this.now();
    this.spaces.set(id, { id, secretHash: hash, rev: 0, docCount: 0, bytes: 0, createdAt: now, lastSeenAt: now, docs: new Map() });
    return { space: id };
  }

  private async check(a: Record<string, unknown>) {
    const sp = await this.authenticate(a.p_space, a.p_auth);
    return { docs: sp.docCount, bytes: sp.bytes, rev: sp.rev };
  }

  private async push(a: Record<string, unknown>) {
    const sp = await this.authenticate(a.p_space, a.p_auth);
    const docs = a.p_docs;
    if (!Array.isArray(docs)) throw new PgError("22023");
    if (docs.length > this.limits.pushItems || JSON.stringify(docs).length > this.limits.pushJson) throw new PgError("OR413");
    // update orbit2.spaces set rev = rev + n … returning rev  (row lock held until commit)
    const base = sp.rev;
    sp.rev += docs.length;
    sp.lastSeenAt = this.now();
    const clockLimit = this.now() + 5 * 60_000;
    const ovh = this.limits.docOverhead;
    const results = docs.map((item, i): string => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return "invalid";
      const { k, updated_at, blob } = item as Record<string, unknown>;
      if (typeof k !== "string" || !K_RE.test(k)) return "invalid";
      if (typeof updated_at !== "string" || !TS_RE.test(updated_at) || !Number.isFinite(Date.parse(updated_at))) return "invalid";
      if (typeof blob !== "string" || !BLOB_RE.test(blob) || blob.length > 65_536) return "invalid";
      if (Date.parse(updated_at) > clockLimit) return "clock";
      const stored = sp.docs.get(k);
      if (stored) {
        // COLLATE "C": canonical ASCII timestamps compare like JS strings.
        if (stored.updated_at > updated_at) return "stale";
        if (stored.updated_at === updated_at) return "ok";
        const delta = blob.length - stored.blob.length;
        if (
          delta > 0 &&
          (sp.bytes + delta + sp.docCount * ovh > this.limits.spaceBytes ||
            this.totals.bytes + delta + this.totals.docs * ovh > this.limits.totalBytes)
        )
          return "quota";
        sp.docs.set(k, { k, updated_at, blob, rev: base + 1 + i });
        sp.bytes += delta;
        this.totals.bytes += delta;
        return "ok";
      }
      if (
        sp.docCount + 1 > this.limits.spaceDocs ||
        sp.bytes + blob.length + (sp.docCount + 1) * ovh > this.limits.spaceBytes ||
        this.totals.bytes + blob.length + (this.totals.docs + 1) * ovh > this.limits.totalBytes
      )
        return "quota";
      sp.docs.set(k, { k, updated_at, blob, rev: base + 1 + i });
      sp.docCount++;
      this.totals.docs++;
      sp.bytes += blob.length;
      this.totals.bytes += blob.length;
      return "ok";
    });
    return { results, rev: sp.rev };
  }

  private async pull(a: Record<string, unknown>) {
    const sp = await this.authenticate(a.p_space, a.p_auth);
    const since = a.p_since === null || a.p_since === undefined ? 0 : Number(a.p_since);
    if (!Number.isSafeInteger(since)) throw new PgError("22P02");
    const rawLimit = a.p_limit === null || a.p_limit === undefined ? 500 : Number(a.p_limit);
    if (!Number.isSafeInteger(rawLimit)) throw new PgError("22P02");
    const limit = Math.min(500, Math.max(1, rawLimit));
    sp.lastSeenAt = this.now();
    const rows = [...sp.docs.values()].filter((r) => r.rev > since).sort((x, y) => x.rev - y.rev);
    const out: FakeRow[] = [];
    let bytes = 0;
    for (const r of rows) {
      if (out.length >= limit) break;
      if (out.length > 0 && bytes + r.blob.length > this.limits.pullBytes) break;
      out.push({ ...r });
      bytes += r.blob.length;
    }
    return { docs: out, rev: out.length ? out[out.length - 1].rev : since, more: out.length < rows.length };
  }

  private async deleteSpace(a: Record<string, unknown>) {
    const sp = await this.authenticate(a.p_space, a.p_auth);
    this.dropSpace(sp);
    return { ok: true };
  }
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/** A middleware that holds matching calls until released (deferred transport for epoch races). */
export function gate(match: (call: Call) => boolean) {
  const held: { call: Call; release: () => void }[] = [];
  let open = false;
  const mw: Middleware = async (call, next) => {
    if (!open && match(call)) await new Promise<void>((release) => held.push({ call, release }));
    return next();
  };
  return {
    mw,
    held,
    /** Resolves once a matching call is waiting. */
    async reached(n = 1): Promise<void> {
      for (let i = 0; i < 1000 && held.length < n; i++) await new Promise((r) => setTimeout(r, 1));
      if (held.length < n) throw new Error("gate never reached");
    },
    release(): void {
      open = true;
      held.splice(0).forEach((h) => h.release());
    },
  };
}
