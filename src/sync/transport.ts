// Transport (PROTOCOL §5.3): a minimal PostgREST RPC client (no supabase-js)
// plus typed, validated wrappers for the §4 functions.
//
//   createRpcClient({url?, anonKey?, fetch?, timeoutMs?})  POST <url>/rest/v1/rpc/<fn>
//   createTransport(client)                                typed sync calls (+ client.rpc for the relay)
//
// Errors: every failure is a SyncError (errors.ts) built from the HTTP status
// and `body.code` only — `body.message` is never read. A cancellation through
// the caller's AbortSignal rejects with a DOMException "AbortError"; our own
// 20 s timeout rejects with SyncError("timeout"); a network failure with
// SyncError("offline"). The anon key is public by design: every function
// checks the space's auth server-side.
import { type PulledDoc, type WireDoc } from "./codec";
import { errorFromResponse, SyncError } from "./errors";
import { canonicalSpace } from "./keys";

export const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL || "https://wmdopfocqufsquzvemka.supabase.co").replace(/\/$/, "");
export const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndtZG9wZm9jcXVmc3F1enZlbWthIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg4NTQ0NDcsImV4cCI6MjA5NDQzMDQ0N30.-NlpzYaBBQajFcwEQODxMj2vkUYOqWoFX4AkMng9_30";

export const RPC_TIMEOUT_MS = 20_000;

export type RpcOptions = {
  /** Cancels the call (rejects with an AbortError). */
  signal?: AbortSignal;
  /** fetch keepalive (e.g. pair_close on pagehide). */
  keepalive?: boolean;
  /** Override the default 20 s timeout for this call. */
  timeoutMs?: number;
};

export interface RpcClient {
  rpc<T = unknown>(fn: string, args: Record<string, unknown>, opts?: RpcOptions): Promise<T>;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export type RpcClientOptions = {
  /** Base URL (default: NEXT_PUBLIC_SUPABASE_URL or the Orbit project). Tests point this at a fake. */
  url?: string;
  anonKey?: string;
  fetch?: FetchLike;
  timeoutMs?: number;
};

export function abortError(): DOMException {
  return new DOMException("Aborted", "AbortError");
}

export const isAbortError = (e: unknown): boolean => !!e && typeof e === "object" && (e as { name?: unknown }).name === "AbortError";

export function createRpcClient(opts: RpcClientOptions = {}): RpcClient {
  const base = (opts.url ?? SUPABASE_URL).replace(/\/$/, "");
  const key = opts.anonKey ?? SUPABASE_ANON_KEY;
  const doFetch: FetchLike = opts.fetch ?? ((input, init) => fetch(input, init));
  const defaultTimeout = opts.timeoutMs ?? RPC_TIMEOUT_MS;

  return {
    async rpc<T>(fn: string, args: Record<string, unknown>, o: RpcOptions = {}): Promise<T> {
      const outer = o.signal;
      if (outer?.aborted) throw abortError();
      const ctl = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        ctl.abort();
      }, o.timeoutMs ?? defaultTimeout);
      const onAbort = () => ctl.abort();
      outer?.addEventListener("abort", onAbort, { once: true });
      let status: number;
      let text: string;
      try {
        const res = await doFetch(`${base}/rest/v1/rpc/${fn}`, {
          method: "POST",
          headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(args),
          signal: ctl.signal,
          keepalive: o.keepalive,
        });
        status = res.status;
        text = await res.text();
      } catch (e) {
        if (outer?.aborted) throw abortError();
        if (timedOut) throw new SyncError("timeout", { cause: e });
        throw new SyncError("offline", { cause: e });
      } finally {
        clearTimeout(timer);
        outer?.removeEventListener("abort", onAbort);
      }
      let body: unknown = null;
      let parsed = true;
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          parsed = false;
        }
      }
      // Errors are classified by status + body.code only (a proxy's HTML 404 still means "function not found").
      if (status < 200 || status >= 300) throw errorFromResponse(status, parsed ? body : null);
      if (!parsed) throw new SyncError("server", { code: `HTTP${status}` });
      return body as T;
    },
  };
}

// ---- Typed §4 calls -----------------------------------------------------------

export type PushResult = "ok" | "stale" | "invalid" | "clock" | "quota";
const PUSH_RESULTS = new Set<string>(["ok", "stale", "invalid", "clock", "quota"]);

export interface Transport {
  /** orbit2_create_space(p_auth) → canonical space id. */
  createSpace(auth: string, signal?: AbortSignal): Promise<{ space: string }>;
  /** orbit2_check: validates the creds and reports the space's size. */
  check(space: string, auth: string, signal?: AbortSignal): Promise<{ docs: number; bytes: number; rev: number }>;
  /** orbit2_push: one result per item, in input order. */
  push(space: string, auth: string, docs: WireDoc[], signal?: AbortSignal): Promise<{ results: PushResult[]; rev: number }>;
  /** orbit2_pull: rows with rev > since, in rev order. */
  pull(space: string, auth: string, since: number, limit: number, signal?: AbortSignal): Promise<{ docs: PulledDoc[]; rev: number; more: boolean }>;
  deleteSpace(space: string, auth: string, signal?: AbortSignal): Promise<void>;
  /** The raw RPC client (pairing relay functions, §6.3). */
  readonly client: RpcClient;
}

const bad = () => new SyncError("server", { code: "BAD_RESPONSE" });
const isInt = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const obj = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw bad();
  return v as Record<string, unknown>;
};

export function createTransport(client: RpcClient = createRpcClient()): Transport {
  return {
    client,
    async createSpace(auth, signal) {
      const r = obj(await client.rpc("orbit2_create_space", { p_auth: auth }, { signal }));
      const space = canonicalSpace(r.space);
      if (!space) throw bad();
      return { space };
    },
    async check(space, auth, signal) {
      const r = obj(await client.rpc("orbit2_check", { p_space: space, p_auth: auth }, { signal }));
      if (!isInt(r.docs) || !isInt(r.bytes) || !isInt(r.rev)) throw bad();
      return { docs: r.docs, bytes: r.bytes, rev: r.rev };
    },
    async push(space, auth, docs, signal) {
      const r = obj(await client.rpc("orbit2_push", { p_space: space, p_auth: auth, p_docs: docs }, { signal }));
      const results = r.results;
      if (!Array.isArray(results) || results.length !== docs.length || !results.every((x) => typeof x === "string" && PUSH_RESULTS.has(x))) throw bad();
      if (!isInt(r.rev)) throw bad();
      return { results: results as PushResult[], rev: r.rev };
    },
    async pull(space, auth, since, limit, signal) {
      const r = obj(await client.rpc("orbit2_pull", { p_space: space, p_auth: auth, p_since: since, p_limit: limit }, { signal }));
      if (!Array.isArray(r.docs) || !isInt(r.rev) || typeof r.more !== "boolean") throw bad();
      const docs: PulledDoc[] = r.docs.map((d) => {
        const x = obj(d);
        // k/updated_at/blob must at least be strings and rev an integer (the codec judges the rest).
        if (typeof x.k !== "string" || typeof x.updated_at !== "string" || typeof x.blob !== "string" || !isInt(x.rev)) throw bad();
        return { k: x.k, updated_at: x.updated_at, blob: x.blob, rev: x.rev };
      });
      return { docs, rev: r.rev, more: r.more };
    },
    async deleteSpace(space, auth, signal) {
      await client.rpc("orbit2_delete_space", { p_space: space, p_auth: auth }, { signal });
    },
  };
}
