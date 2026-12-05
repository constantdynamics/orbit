// Pairing relay client (PROTOCOL §6.3) plus the small timing helpers both pairing machines share.
//
// The relay is a server-side state machine: open → joined → delivered → fetched, with the side exits
// rejected / superseded / closed; an expired or unknown row is reported as "gone". A authenticates with
// the space credentials (p_space + p_auth); B is anonymous and only knows the lookup L.
// Responses are validated here (shape and types); the machines decode the base64url fields strictly.
// Every failure is a SyncError (transport.ts); a cancelled call rejects with an AbortError.
import { SyncError, type SyncErrorKind } from "../errors";
import type { SyncEngine } from "../engine";
import type { RpcClient } from "../transport";

export type RelayState = "open" | "joined" | "delivered" | "fetched" | "rejected" | "superseded" | "closed" | "gone";
const STATES = new Set<string>(["open", "joined", "delivered", "fetched", "rejected", "superseded", "closed", "gone"]);

/** Every response carries `expires_in` (server clock, whole seconds) where a row exists; null otherwise. */
export type Reply = { state: RelayState; expiresIn: number | null };

export interface Relay {
  // A (authenticated)
  open(space: string, auth: string, nonce: string, msgA: string, signal?: AbortSignal): Promise<{ lookup: string; expiresIn: number }>;
  poll(space: string, auth: string, lookup: string, signal?: AbortSignal): Promise<Reply & { msgB: string | null; tagB: string | null }>;
  deliver(space: string, auth: string, lookup: string, msgB: string, box: string, signal?: AbortSignal): Promise<Reply>;
  reject(space: string, auth: string, lookup: string, msgB: string, signal?: AbortSignal): Promise<Reply>;
  close(space: string, auth: string, lookup: string, opts?: { signal?: AbortSignal; keepalive?: boolean }): Promise<Reply>;
  // B (anonymous)
  peek(lookup: string, signal?: AbortSignal): Promise<{ state: "open"; nonce: string; msgA: string; expiresIn: number } | { state: "gone"; expiresIn: null }>;
  join(lookup: string, nonce: string, msgB: string, tagB: string, signal?: AbortSignal): Promise<Reply>;
  fetch(lookup: string, msgB: string, signal?: AbortSignal): Promise<Reply & { box: string | null }>;
}

const bad = () => new SyncError("server", { code: "BAD_RESPONSE" });

function obj(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw bad();
  return v as Record<string, unknown>;
}

function parse(v: unknown): Reply & { raw: Record<string, unknown> } {
  const r = obj(v);
  if (typeof r.state !== "string" || !STATES.has(r.state)) throw bad();
  const e = r.expires_in;
  if (e !== undefined && e !== null && !(typeof e === "number" && Number.isFinite(e) && e >= 0)) throw bad();
  return { state: r.state as RelayState, expiresIn: typeof e === "number" ? Math.ceil(e) : null, raw: r };
}

const reply = (v: unknown): Reply => {
  const { state, expiresIn } = parse(v);
  return { state, expiresIn };
};

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

export function createRelay(client: RpcClient): Relay {
  const call = (fn: string, args: Record<string, unknown>, signal?: AbortSignal, keepalive?: boolean) => client.rpc(`orbit2_pair_${fn}`, args, { signal, keepalive });
  return {
    async open(space, auth, nonce, msgA, signal) {
      const r = obj(await call("open", { p_space: space, p_auth: auth, p_nonce: nonce, p_msg_a: msgA }, signal));
      const e = r.expires_in;
      if (typeof r.lookup !== "string" || typeof e !== "number" || !Number.isFinite(e) || e < 0) throw bad();
      return { lookup: r.lookup, expiresIn: Math.ceil(e) };
    },
    async poll(space, auth, lookup, signal) {
      const { raw, ...r } = parse(await call("poll", { p_space: space, p_auth: auth, p_lookup: lookup }, signal));
      const msgB = str(raw.msg_b);
      const tagB = str(raw.tag_b);
      if (r.state === "joined" && (msgB === null || tagB === null)) throw bad();
      return { ...r, msgB: r.state === "joined" ? msgB : null, tagB: r.state === "joined" ? tagB : null };
    },
    async deliver(space, auth, lookup, msgB, box, signal) {
      return reply(await call("deliver", { p_space: space, p_auth: auth, p_lookup: lookup, p_msg_b: msgB, p_box: box }, signal));
    },
    async reject(space, auth, lookup, msgB, signal) {
      return reply(await call("reject", { p_space: space, p_auth: auth, p_lookup: lookup, p_msg_b: msgB }, signal));
    },
    async close(space, auth, lookup, opts = {}) {
      return reply(await call("close", { p_space: space, p_auth: auth, p_lookup: lookup }, opts.signal, opts.keepalive));
    },
    async peek(lookup, signal) {
      const { raw, state, expiresIn } = parse(await call("peek", { p_lookup: lookup }, signal));
      if (state !== "open") return { state: "gone", expiresIn: null };
      const nonce = str(raw.nonce);
      const msgA = str(raw.msg_a);
      if (nonce === null || msgA === null || expiresIn === null) throw bad();
      return { state, nonce, msgA, expiresIn };
    },
    async join(lookup, nonce, msgB, tagB, signal) {
      return reply(await call("join", { p_lookup: lookup, p_nonce: nonce, p_msg_b: msgB, p_tag_b: tagB }, signal));
    },
    async fetch(lookup, msgB, signal) {
      const { raw, ...r } = parse(await call("fetch", { p_lookup: lookup, p_msg_b: msgB }, signal));
      const box = str(raw.box);
      if ((r.state === "fetched" || r.state === "delivered") && box === null) throw bad();
      return { ...r, box: r.state === "fetched" || r.state === "delivered" ? box : null };
    },
  };
}

// ---- timing helpers ---------------------------------------------------------------------------------------

/** Clock + sleep, injected so tests run the machines on a fake clock. `sleep` resolves early (never rejects) on abort. */
export type PairClock = { now(): number; sleep(ms: number, signal?: AbortSignal): Promise<void> };

export const realClock: PairClock = {
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise<void>((resolve) => {
      if (signal?.aborted) return resolve();
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      signal?.addEventListener("abort", done, { once: true });
    }),
};

/**
 * Sequential polling pause that an outside event (visibility, focus, app resume) can cut short. A wake that
 * arrives while no pause is running makes the next pause return at once.
 */
export class Waker {
  private ctl: AbortController | null = null;
  private pending = false;

  constructor(private readonly clock: PairClock) {}

  async wait(ms: number, signal?: AbortSignal): Promise<void> {
    if (this.pending || signal?.aborted) {
      this.pending = false;
      return;
    }
    const ctl = new AbortController();
    this.ctl = ctl;
    const onAbort = () => ctl.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      await this.clock.sleep(ms, ctl.signal);
    } finally {
      signal?.removeEventListener("abort", onAbort);
      if (this.ctl === ctl) this.ctl = null;
    }
  }

  wake(): void {
    if (this.ctl) this.ctl.abort();
    else this.pending = true;
  }
}

/** Poll interval while a pairing session is active (§6.7). */
export const PAIR_POLL_MS = 1_500;

/** Backoff after the n-th consecutive network failure: 2, 4, 8 s, then 10 s. */
export const backoffMs = (n: number): number => Math.min(10_000, 1_000 * 2 ** Math.max(1, n));

/** Failures worth retrying in a pairing loop (the relay calls are idempotent). */
export const TRANSIENT: ReadonlySet<SyncErrorKind> = new Set<SyncErrorKind>(["offline", "timeout", "server", "rate"]);

/** What the pairing machines need from the sync engine (a subset of SyncEngine; tests pass the real one). */
export type PairEngine = Pick<SyncEngine, "ready" | "session" | "createSpace" | "pairedSpace" | "firstPushPending" | "flush" | "status" | "prepareJoin" | "commitJoin" | "cancelJoin">;
