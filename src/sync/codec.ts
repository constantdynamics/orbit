// Documents on the wire (PROTOCOL §3).
//
//   k         = first 32 chars of b64u(HMAC-SHA-256(name, utf8(coll + "\u0000" + id)))
//   P         = utf8(JSON.stringify({c: coll, d: doc}))
//   AAD       = utf8("orbit2/v1|1|" + k + "|" + updated_at)
//   blob      = "1." + b64u(iv(12) || AES-GCM(enc, iv, P, AAD))      (≤ 65 536 chars)
//
// open() never throws: it returns {ok:true, coll, doc} or {ok:false, why}.
// Besides the §3 shape rules, open() also requires the singletons' fixed ids
// (settings/"settings", timer/"timer").
//
// Forward compatibility: a doc of a well-formed collection name this build does
// not know (a newer Orbit, or Tep) opens as {ok:false, why:"unknown-coll"}; the
// engine ignores it silently (no skip, no warning). A build that learns new
// collections bumps KNOWN, which makes its next cycle a full pull (creds.known).
import type { CollName } from "@/domain/types";
import type { AnyDoc } from "@/store/store";
import { concat, fromB64u, fromUtf8, own, randomBytes, toB64u, utf8 } from "./bytes";
import { READER } from "./keys";

/** The 15 synced collections (13 keyed collections + the two singletons). */
export const COLLS: readonly CollName[] = [
  "tasks",
  "lists",
  "categories",
  "moments",
  "exceptions",
  "prepChecks",
  "dayPlans",
  "sessions",
  "notes",
  "goals",
  "weeks",
  "rewards",
  "purchases",
  "settings",
  "timer",
];
const COLL_SET = new Set<string>(COLLS);
export const isColl = (c: unknown): c is CollName => typeof c === "string" && COLL_SET.has(c);

/**
 * Version of the collection set this build knows: 1 = Orbit 2.1 (the first 10),
 * 2 = + notes, goals, weeks, rewards, purchases (2.2). Bump it with every new collection.
 */
export const KNOWN = 2;

/** A collection name another app version may use (same rule as Tep; "meta" is never one). */
export const COLL_NAME_RE = /^[a-z][A-Za-z0-9]{0,39}$/;

/** Canonical Date.prototype.toISOString() output (24 chars). */
export const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * True when `s` is exactly what toISOString() produces for a real instant (regex AND round trip), from year 0001
 * on: JavaScript round-trips year 0000, but the server (Postgres has no year 0) answers `invalid`, which would keep
 * the doc out of sync for good (and make rotate impossible). The engine re-stamps such a doc instead.
 */
export function isCanonicalTs(s: unknown): s is string {
  if (typeof s !== "string" || !TS_RE.test(s) || s.startsWith("0000")) return false;
  const t = Date.parse(s);
  return Number.isFinite(t) && new Date(t).toISOString() === s;
}
export const K_RE = /^[A-Za-z0-9_-]{32}$/;
export const MAX_BLOB = 65_536;
const IV_LEN = 12;
const TAG_LEN = 16;

export type WireDoc = { k: string; updated_at: string; blob: string };
export type PulledDoc = WireDoc & { rev: number };

export type OpenWhy = "newer-format" | "bad-format" | "tag" | "shape" | "unknown-coll";
export type Opened = { ok: true; coll: CollName; doc: AnyDoc } | { ok: false; why: OpenWhy };

/** Anything holding the session's keys (a Session satisfies it). */
type NameKey = { name: CryptoKey };
type EncKey = { enc: CryptoKey };

export async function opaqueKey(s: NameKey, coll: string, id: string): Promise<string> {
  const mac = await crypto.subtle.sign("HMAC", s.name, utf8(`${coll}\u0000${id}`));
  return toB64u(new Uint8Array(mac)).slice(0, 32);
}

export const aadFor = (k: string, updatedAt: string): string => `orbit2/v1|1|${k}|${updatedAt}`;

/**
 * Encrypt one local doc. Throws a TypeError for a doc that cannot be sealed
 * (empty id, non-canonical updatedAt). `opts.iv` exists ONLY for the
 * known-answer test; real seals always draw a fresh random IV.
 */
export async function seal(s: NameKey & EncKey, coll: CollName, doc: AnyDoc, opts: { iv?: Uint8Array } = {}): Promise<WireDoc> {
  if (!isColl(coll)) throw new TypeError("unknown collection");
  if (typeof doc?.id !== "string" || !doc.id) throw new TypeError("doc without id");
  if (!isCanonicalTs(doc.updatedAt)) throw new TypeError("non-canonical updatedAt");
  const k = await opaqueKey(s, coll, doc.id);
  const iv = opts.iv ? own(opts.iv) : randomBytes(IV_LEN);
  if (iv.length !== IV_LEN) throw new TypeError("iv must be 12 bytes");
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: utf8(aadFor(k, doc.updatedAt)) },
    s.enc,
    utf8(JSON.stringify({ c: coll, d: doc })),
  );
  return { k, updated_at: doc.updatedAt, blob: `1.${toB64u(concat(iv, new Uint8Array(ct)))}` };
}

const BLOB_RE = /^(\d+)\.[A-Za-z0-9_-]+$/;
const PREFIX_RE = /^(\d+)\./;

/** Decrypt one wire doc. Never throws (§3). `reader` is the highest format this build reads. */
export async function open(s: EncKey, w: unknown, reader: number = READER): Promise<Opened> {
  try {
    if (!w || typeof w !== "object") return { ok: false, why: "bad-format" };
    const { k, updated_at, blob } = w as Partial<WireDoc>;
    if (typeof k !== "string" || typeof updated_at !== "string" || typeof blob !== "string") return { ok: false, why: "bad-format" };
    const prefix = PREFIX_RE.exec(blob);
    if (prefix && Number(prefix[1]) > reader) return { ok: false, why: "newer-format" };
    const m = BLOB_RE.exec(blob);
    if (!m || m[1] !== "1") return { ok: false, why: "bad-format" };
    const raw = fromB64u(blob.slice(2));
    if (!raw || raw.length < IV_LEN + TAG_LEN) return { ok: false, why: "bad-format" };
    let plain: ArrayBuffer;
    try {
      plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: raw.slice(0, IV_LEN), additionalData: utf8(aadFor(k, updated_at)) },
        s.enc,
        raw.slice(IV_LEN),
      );
    } catch {
      return { ok: false, why: "tag" };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(fromUtf8(new Uint8Array(plain)));
    } catch {
      return { ok: false, why: "shape" };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ok: false, why: "shape" };
    const { c, d } = parsed as { c?: unknown; d?: unknown };
    if (!isColl(c) && typeof c === "string" && c !== "meta" && COLL_NAME_RE.test(c) && d && typeof d === "object" && !Array.isArray(d)) return { ok: false, why: "unknown-coll" };
    if (!isColl(c) || !d || typeof d !== "object" || Array.isArray(d)) return { ok: false, why: "shape" };
    const doc = d as AnyDoc;
    if (typeof doc.id !== "string" || !doc.id || doc.updatedAt !== updated_at) return { ok: false, why: "shape" };
    // The singletons have fixed ids; anything else would overwrite meta.settings/timer with a stray doc.
    if ((c === "settings" || c === "timer") && doc.id !== c) return { ok: false, why: "shape" };
    return { ok: true, coll: c, doc };
  } catch {
    // Defensive: open() must never reject (one bad row may not sink a page).
    return { ok: false, why: "bad-format" };
  }
}
