// In-memory fake of the pairing relay (PROTOCOL §6.3, as implemented by the orbit2 SQL migration and
// documented in supabase/README-orbit2.md), registered on a FakeServer so tests run the real RPC client.
//
//   const server = new FakeServer();
//   const relay = installRelay(server);   // orbit2_pair_open/poll/deliver/reject/close/peek/join/fetch
//   server.now = clock.now;               // expiry, extension and purge follow the fake clock
//
// Semantics: states open → joined → delivered → fetched, side exits rejected/superseded/closed; a row with
// expires_at <= now() is "gone". Lifetime 10 min from open; join and deliver extend to
// least(greatest(expires_at, now + 3 min), created_at + 15 min). expires_in = whole seconds, rounded up.
// pair_open supersedes the space's other active rows, caps active rows at 100 and allocates a random free
// lookup (≤ 50 tries); malformed parameters ⇒ 22023 (checked before the rate limits); peek + join calls that
// find no row share a 300/10 min bucket, calls that find a row count only against that row (20 tries); open has 60/h. Every A statement also filters on the caller's space. Deleting a space
// cascades to its rows.
import { CODE_ALPHABET } from "../pairing/code";
import { type FakeServer, PgError } from "./fakeServer";

export type PairState = "open" | "joined" | "delivered" | "fetched" | "rejected" | "superseded" | "closed";

export type FakePairing = {
  lookup: string;
  spaceId: string;
  nonce: string;
  msgA: string;
  msgB: string | null;
  tagB: string | null;
  box: string | null;
  state: PairState;
  createdAt: number;
  expiresAt: number;
  /** pair_peek + pair_join calls that found this row. */
  tries: number;
};

const MIN = 60_000;
const HOUR = 60 * MIN;
const ACTIVE = new Set<PairState>(["open", "joined", "delivered"]);
const LOOKUP_RE = /^[A-HJ-NP-Z2-9]{3}$/;
const b64 = (n: number) => new RegExp(`^[A-Za-z0-9_-]{${n}}$`);
const NONCE_RE = b64(22);
const MSG_RE = b64(43);
const TAG_RE = b64(86);
const BOX_RE = /^1\.[A-Za-z0-9_-]+$/;

export type FakeRelay = {
  readonly rows: Map<string, FakePairing>;
  /** Force the next lookups pair_open allocates (tests). */
  nextLookups: string[];
  readonly limits: { openPerHour: number; lookupPer10Min: number; triesPerLookup: number; active: number };
};

function randomLookup(): string {
  const b = new Uint8Array(3);
  crypto.getRandomValues(b);
  return [...b].map((x) => CODE_ALPHABET[x & 31]).join("");
}

export function installRelay(server: FakeServer): FakeRelay {
  const rows = new Map<string, FakePairing>();
  const relay: FakeRelay = { rows, nextLookups: [], limits: { openPerHour: 60, lookupPer10Min: 300, triesPerLookup: 20, active: 100 } };
  const now = () => server.now();
  const expired = (p: FakePairing) => p.expiresAt <= now();
  const expiresIn = (p: FakePairing) => Math.max(0, Math.ceil((p.expiresAt - now()) / 1000));
  const live = (p: FakePairing) => ({ state: p.state, expires_in: expiresIn(p) });
  const gone = () => ({ state: "gone" });
  const extend = (p: FakePairing) => {
    p.expiresAt = Math.min(Math.max(p.expiresAt, now() + 3 * MIN), p.createdAt + 15 * MIN);
  };
  const purge = () => {
    for (const [k, p] of rows) if (p.expiresAt < now() - 5 * MIN) rows.delete(k);
  };
  const need = (v: unknown, re: RegExp, max?: number): string => {
    if (typeof v !== "string" || !re.test(v) || (max !== undefined && v.length > max)) throw new PgError("22023");
    return v;
  };
  /** A lookup that found nothing: the global bucket. */
  const miss = () => {
    server.rateLimit("pair_lookup", relay.limits.lookupPer10Min, 10 * MIN);
    return gone();
  };
  /** A lookup that found row p: only p's own budget (a refused call does not count). */
  const hit = (p: FakePairing) => {
    if (p.tries + 1 > relay.limits.triesPerLookup) throw new PgError("OR429");
    p.tries++;
  };
  /** A's view: only a live row of the caller's own space. */
  const mine = (spaceId: string, lookup: string) => {
    const p = rows.get(lookup);
    return p && p.spaceId === spaceId && !expired(p) ? p : null;
  };

  server.define("orbit2_pair_open", ["p_space", "p_auth", "p_nonce", "p_msg_a"], async (a) => {
    const sp = await server.authenticate(a.p_space, a.p_auth);
    const nonce = need(a.p_nonce, NONCE_RE);
    const msgA = need(a.p_msg_a, MSG_RE);
    server.rateLimit("pair_open", relay.limits.openPerHour, HOUR);
    purge();
    for (const p of rows.values()) if (p.spaceId === sp.id && ACTIVE.has(p.state) && !expired(p)) p.state = "superseded";
    const active = [...rows.values()].filter((p) => ACTIVE.has(p.state) && !expired(p)).length;
    if (active >= relay.limits.active) throw new PgError("OR429");
    let lookup: string | null = null;
    for (let i = 0; i < 50 && !lookup; i++) {
      const l = relay.nextLookups.shift() ?? randomLookup();
      if (!rows.has(l)) lookup = l;
    }
    if (!lookup) throw new PgError("OR429");
    const t = now();
    rows.set(lookup, { lookup, spaceId: sp.id, nonce, msgA, msgB: null, tagB: null, box: null, state: "open", createdAt: t, expiresAt: t + 10 * MIN, tries: 0 });
    return { lookup, expires_in: 600 };
  });

  server.define("orbit2_pair_poll", ["p_space", "p_auth", "p_lookup"], async (a) => {
    const sp = await server.authenticate(a.p_space, a.p_auth);
    const p = mine(sp.id, need(a.p_lookup, LOOKUP_RE));
    if (!p) return gone();
    return p.state === "joined" ? { ...live(p), msg_b: p.msgB, tag_b: p.tagB } : live(p);
  });

  server.define("orbit2_pair_deliver", ["p_space", "p_auth", "p_lookup", "p_msg_b", "p_box"], async (a) => {
    const sp = await server.authenticate(a.p_space, a.p_auth);
    const lookup = need(a.p_lookup, LOOKUP_RE);
    const msgB = need(a.p_msg_b, MSG_RE);
    const box = need(a.p_box, BOX_RE, 512);
    const p = mine(sp.id, lookup);
    if (!p || p.msgB !== msgB) return gone();
    if (p.state === "joined") {
      p.box = box;
      p.state = "delivered";
      extend(p);
      return live(p);
    }
    if ((p.state === "delivered" || p.state === "fetched") && p.box === box) return live(p);
    return gone();
  });

  server.define("orbit2_pair_reject", ["p_space", "p_auth", "p_lookup", "p_msg_b"], async (a) => {
    const sp = await server.authenticate(a.p_space, a.p_auth);
    const lookup = need(a.p_lookup, LOOKUP_RE);
    const msgB = need(a.p_msg_b, MSG_RE);
    const p = mine(sp.id, lookup);
    if (!p || p.msgB !== msgB || (p.state !== "joined" && p.state !== "rejected")) return gone();
    p.state = "rejected";
    return live(p);
  });

  server.define("orbit2_pair_close", ["p_space", "p_auth", "p_lookup"], async (a) => {
    const sp = await server.authenticate(a.p_space, a.p_auth);
    const p = mine(sp.id, need(a.p_lookup, LOOKUP_RE));
    if (!p) return gone();
    if (ACTIVE.has(p.state)) p.state = "closed";
    return live(p);
  });

  server.define("orbit2_pair_peek", ["p_lookup"], async (a) => {
    const lookup = need(a.p_lookup, LOOKUP_RE);
    purge();
    const p = rows.get(lookup);
    if (!p || p.state !== "open" || expired(p)) return miss();
    hit(p);
    return { state: "open", nonce: p.nonce, msg_a: p.msgA, expires_in: expiresIn(p) };
  });

  server.define("orbit2_pair_join", ["p_lookup", "p_nonce", "p_msg_b", "p_tag_b"], async (a) => {
    const lookup = need(a.p_lookup, LOOKUP_RE);
    const nonce = need(a.p_nonce, NONCE_RE);
    const msgB = need(a.p_msg_b, MSG_RE);
    const tagB = need(a.p_tag_b, TAG_RE);
    const p = rows.get(lookup);
    if (!p || expired(p) || p.nonce !== nonce) return miss();
    if (p.state === "open") {
      hit(p);
      p.state = "joined";
      p.msgB = msgB;
      p.tagB = tagB;
      extend(p);
      return live(p);
    }
    // Idempotent retry: same lookup + nonce already holding the same msg_b and tag_b.
    if (p.msgB === msgB && p.tagB === tagB && (p.state === "joined" || p.state === "delivered" || p.state === "fetched" || p.state === "rejected")) {
      hit(p);
      return live(p);
    }
    return miss();
  });

  server.define("orbit2_pair_fetch", ["p_lookup", "p_msg_b"], async (a) => {
    const lookup = need(a.p_lookup, LOOKUP_RE);
    const msgB = need(a.p_msg_b, MSG_RE);
    const p = rows.get(lookup);
    if (!p || expired(p) || p.msgB !== msgB) return gone();
    if (p.state === "delivered" || p.state === "fetched") {
      p.state = "fetched";
      return { state: "fetched", box: p.box, expires_in: expiresIn(p) };
    }
    if (p.state === "joined" || p.state === "rejected") return live(p);
    return gone();
  });

  server.onDeleteSpace((spaceId) => {
    for (const [k, p] of rows) if (p.spaceId === spaceId) rows.delete(k);
  });

  return relay;
}
