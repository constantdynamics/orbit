// CPace for Orbit code pairing (PROTOCOL §6.2).
//
// Pinned: draft-irtf-cfrg-cpace-21, cipher suite CPACE-RISTR255-SHA512, initiator-responder mode
// (transcript_ir). DSI = "CPaceRistretto255", H = SHA-512 (s_in_bytes 128), CI = "orbit2/pair/v1",
// PRS = ASCII of code symbols 4–8 (5 bytes), sid = nonceA (16 random bytes from A), ADa = "A", ADb = "B"
// (implicit, never sent). The ristretto255 test vectors of the draft are unchanged since -19.
//
// Part 1 below is the verified module of scratchpad crypto/CPACE-NOTES.md §5 (byte-for-byte checked against
// every ristretto255 vector of the draft and against libsodium). Part 2 is Orbit's layer on top of it:
// key confirmation (the draft's suggested construction) and the box that carries {space, master} to B.
//
// Dependencies: @noble/curves 2.4.0 + @noble/hashes 2.4.0 (pinned exactly, ".js" subpath exports).
// Imported STATICALLY (no lazy chunk: a lazy chunk can 404 right after a deploy; ~15 KB gzip).
// Never log, persist or expose K, the generator g, the scalars y or ISK: only Y (public share), tag_b and
// the box leave this module.
//
// Security bound: at most 1 password guess per session by a fake B (A rejects and opens a new code) plus
// 1 per B attempt by a fake A (only the server can play A towards B) ≈ 2·2^-25 per code; there is no offline
// attack, because every guess needs a live protocol run.
// Rejected alternatives (kept on purpose):
// - a box wrapped with a key derived from the code (KDF): offline search over 25 bits takes GPU-minutes;
// - QR-only pairing: laptops without BarcodeDetector could not join;
// - ECDH + a short authentication string: more states, and it relies on users comparing strings;
// - home-made MAC schemes: CPace is a reviewed PAKE with test vectors.
// Accepted deviation from a SHALL: the draft wants the generator map in constant time; noble's element
// derivation branches on secret data and BigInt arithmetic is variable-time. Exploiting that needs precise
// timing on the user's own device, which is outside Orbit's threat model (the adversary is the server).
import { ristretto255, ristretto255_hasher } from "@noble/curves/ed25519.js";
import { bytesToNumberLE, concatBytes, equalBytes, randomBytes } from "@noble/curves/utils.js";
import { sha512 } from "@noble/hashes/sha2.js";
import { fromB64u, fromUtf8, toB64u } from "../bytes";
import { canonicalSpace, isMaster } from "../keys";

// ---- Part 1: CPace building blocks (verified) ----------------------------------------------------------

/** Bytes backed by a plain ArrayBuffer, so results go straight into WebCrypto (`BufferSource`). */
export type Bytes = Uint8Array<ArrayBuffer>;
/** A ristretto255 group element in noble's internal representation (never sent on the wire). */
export type RistrettoPoint = InstanceType<typeof ristretto255.Point>;

const Point = ristretto255.Point;
const utf8 = (s: string): Bytes => new TextEncoder().encode(s) as Bytes;

/** G_Ristretto255.DSI */
export const DSI = utf8("CPaceRistretto255");
/** G.DSI || b"_ISK" (domain separator of the ISK hash). */
export const DSI_ISK = utf8("CPaceRistretto255_ISK");
/** H.s_in_bytes: input block size of SHA-512. */
export const H_S_IN_BYTES = 128;
/** G.I: public encoding of the neutral element (identity) of ristretto255. */
const G_I = new Uint8Array(32);

/** Thrown when the peer's share is invalid; the protocol MUST abort. */
export class CPaceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CPaceError";
  }
}

/** prepend_len: LEB128-encoded length of `data`, followed by `data`. */
export function prependLen(data: Uint8Array): Bytes {
  const prefix: number[] = [];
  let n = data.length;
  do {
    const low = n & 0x7f;
    n = Math.floor(n / 128);
    prefix.push(n > 0 ? low | 0x80 : low);
  } while (n > 0);
  return concatBytes(Uint8Array.from(prefix), data) as Bytes;
}

/** lv_cat(a0, a1, ...) = prepend_len(a0) || prepend_len(a1) || ... */
export function lvCat(...parts: Uint8Array[]): Bytes {
  return concatBytes(...parts.map(prependLen)) as Bytes;
}

/** generator_string(DSI, PRS, CI, sid, s_in_bytes) = lv_cat(DSI, PRS, zero_bytes(len_zpad), CI, sid). */
export function generatorString(dsi: Uint8Array, prs: Uint8Array, ci: Uint8Array, sid: Uint8Array, sInBytes: number): Bytes {
  const lenZpad = Math.max(0, sInBytes - 1 - prependLen(prs).length - prependLen(dsi).length);
  return lvCat(dsi, prs, new Uint8Array(lenZpad), ci, sid);
}

/**
 * G.calculate_generator(H, PRS, CI, sid): element_derivation(SHA-512(generator_string(...))).
 * element_derivation is RFC 9496 §4.3.4 ("from uniform bytes", 64 bytes) = noble's `deriveToCurve`.
 * NOT `ristretto255_hasher.hashToCurve`: that is RFC 9380 hash_to_ristretto255 (expand_message_xmd + DST).
 * The generator is secret (it encodes the password): never send or log it.
 */
export function calculateGenerator(prs: Uint8Array, ci: Uint8Array, sid: Uint8Array): RistrettoPoint {
  const genStrHash = sha512(generatorString(DSI, prs, ci, sid, H_S_IN_BYTES)); // 64 bytes = 2 * field_size_bytes
  if (typeof ristretto255_hasher.deriveToCurve !== "function") throw new Error("@noble/curves without deriveToCurve");
  return ristretto255_hasher.deriveToCurve(genStrHash);
}

/**
 * G.sample_scalar() as RECOMMENDED by the draft: 32 random bytes, clear the bits above
 * group_size_bits = 252, read little-endian. Result is in [1, 2^252) ⊂ [1, L); 0 is re-drawn.
 * Uses crypto.getRandomValues (throws if unavailable: no insecure fallback).
 */
export function sampleScalar(): bigint {
  for (;;) {
    const bytes = randomBytes(32);
    bytes[31] &= 0x0f;
    const y = bytesToNumberLE(bytes);
    bytes.fill(0);
    if (Point.Fn.isValidNot0(y)) return y;
  }
}

/** G.scalar_mult(y, g): encode(y * g). `y` must be in [1, L). */
export function scalarMult(y: bigint, g: RistrettoPoint): Bytes {
  return g.multiply(y).toBytes() as Bytes;
}

/**
 * G.scalar_mult_vfy(y, X) with the protocol's abort folded in: decode X (32 bytes, canonical
 * RFC 9496 encoding, else abort), K = encode(y * decode(X)), abort if K == G.I (X was the identity).
 * Where the draft returns G.I, this throws CPaceError.
 */
export function scalarMultVfy(y: bigint, X: Uint8Array): Bytes {
  let P: RistrettoPoint;
  try {
    P = Point.fromBytes(X);
  } catch {
    throw new CPaceError("CPace: invalid point encoding");
  }
  const K = P.multiply(y).toBytes() as Bytes;
  if (equalBytes(K, G_I)) throw new CPaceError("CPace: identity element");
  return K;
}

/** transcript_ir(Ya, ADa, Yb, ADb) = lv_cat(Ya, ADa) || lv_cat(Yb, ADb). */
export function transcriptIr(Ya: Uint8Array, ADa: Uint8Array, Yb: Uint8Array, ADb: Uint8Array): Bytes {
  return concatBytes(lvCat(Ya, ADa), lvCat(Yb, ADb)) as Bytes;
}

/** ISK = SHA-512(lv_cat(DSI || "_ISK", sid, K) || transcript_ir(Ya, ADa, Yb, ADb)), 64 bytes. */
export function isk(sid: Uint8Array, K: Uint8Array, Ya: Uint8Array, ADa: Uint8Array, Yb: Uint8Array, ADb: Uint8Array): Bytes {
  return sha512(concatBytes(lvCat(DSI_ISK, sid, K), transcriptIr(Ya, ADa, Yb, ADb))) as Bytes;
}

/** Both roles, step 1: g = calculate_generator(PRS, CI, sid), fresh y, Y = scalar_mult(y, g). Send Y; keep y secret, use once. */
export function createShare(prs: Uint8Array, ci: Uint8Array, sid: Uint8Array): { y: bigint; Y: Bytes } {
  const y = sampleScalar();
  return { y, Y: scalarMult(y, calculateGenerator(prs, ci, sid)) };
}

/** Initiator A, after receiving Yb: K = scalar_mult_vfy(ya, Yb) → ISK. Throws CPaceError on an invalid Yb. */
export function initiatorIsk(ya: bigint, sid: Uint8Array, Ya: Uint8Array, ADa: Uint8Array, Yb: Uint8Array, ADb: Uint8Array): Bytes {
  return isk(sid, scalarMultVfy(ya, Yb), Ya, ADa, Yb, ADb);
}

/** Responder B, after receiving Ya: K = scalar_mult_vfy(yb, Ya) → ISK. Throws CPaceError on an invalid Ya. */
export function responderIsk(yb: bigint, sid: Uint8Array, Ya: Uint8Array, ADa: Uint8Array, Yb: Uint8Array, ADb: Uint8Array): Bytes {
  return isk(sid, scalarMultVfy(yb, Ya), Ya, ADa, Yb, ADb);
}

// ---- Part 2: Orbit's layer (key confirmation and the box) -----------------------------------------------

/** Channel identifier, also the HKDF salt of the box key and the prefix of the box AAD. */
export const CI = utf8("orbit2/pair/v1");
export const AD_A = utf8("A");
export const AD_B = utf8("B");
/** Bytes of sid = nonceA. */
export const SID_BYTES = 16;

/** PRS: the ASCII bytes of code symbols 4–8 (`prs` is already normalised by code.ts). */
export const prsBytes = (prs: string): Bytes => utf8(prs);

/** Key confirmation key (the draft's suggested construction): SHA-512("CPaceMac" || sid || ISK). */
export function macKey(sid: Uint8Array, iskBytes: Uint8Array): Bytes {
  return sha512(concatBytes(utf8("CPaceMac"), sid, iskBytes)) as Bytes;
}

async function hmacKey(sid: Uint8Array, iskBytes: Uint8Array, usage: "sign" | "verify"): Promise<CryptoKey> {
  const raw = macKey(sid, iskBytes);
  try {
    return await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-512" }, false, [usage]);
  } finally {
    raw.fill(0);
  }
}

/** B's confirmation tag: tag_b = HMAC-SHA-512(mac_key, lv_cat(Yb, "B")), 64 bytes (wire: b64u 86 chars). */
export async function tagB(sid: Uint8Array, iskBytes: Uint8Array, Yb: Uint8Array): Promise<Bytes> {
  const key = await hmacKey(sid, iskBytes, "sign");
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, lvCat(Yb, AD_B)));
}

/** A checks tag_b with WebCrypto's constant-time verify (never a byte compare in JavaScript). */
export async function verifyTagB(sid: Uint8Array, iskBytes: Uint8Array, Yb: Uint8Array, tag: Uint8Array): Promise<boolean> {
  if (tag.length !== 64) return false;
  const key = await hmacKey(sid, iskBytes, "verify");
  return crypto.subtle.verify("HMAC", key, new Uint8Array(tag), lvCat(Yb, AD_B));
}

/** What the box carries from A to B. */
export type BoxPayload = { space: string; master: string };

async function boxKey(iskBytes: Uint8Array, usage: "encrypt" | "decrypt"): Promise<CryptoKey> {
  const ikm = await crypto.subtle.importKey("raw", new Uint8Array(iskBytes), "HKDF", false, ["deriveBits"]);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: CI, info: utf8("box") }, ikm, 256));
  try {
    return await crypto.subtle.importKey("raw", bits, { name: "AES-GCM" }, false, [usage]);
  } finally {
    bits.fill(0);
  }
}

const boxAad = (lookup: string): Bytes => utf8(`orbit2/pair/v1|box|${lookup}`);
const BOX_RE = /^1\.[A-Za-z0-9_-]+$/;
/** Server limit on the box column (PROTOCOL §6.3). */
export const MAX_BOX = 512;

/**
 * box = "1." + b64u(iv(12) || AES-256-GCM(HKDF-SHA-256(ISK, "orbit2/pair/v1", "box"), iv,
 * utf8(JSON.stringify({v:1, space, master})), AAD = "orbit2/pair/v1|box|" + L)). ≈ 185 chars.
 * `iv` is for the known-answer test only.
 */
export async function sealBox(iskBytes: Uint8Array, lookup: string, payload: BoxPayload, opts: { iv?: Uint8Array } = {}): Promise<string> {
  const key = await boxKey(iskBytes, "encrypt");
  const iv = opts.iv ? new Uint8Array(opts.iv) : (randomBytes(12) as Bytes);
  const plain = utf8(JSON.stringify({ v: 1, space: payload.space, master: payload.master }));
  try {
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: boxAad(lookup) }, key, plain));
    return `1.${toB64u(concatBytes(iv, ct))}`;
  } finally {
    plain.fill(0);
  }
}

/**
 * Open and validate a box: `{v: 1, space (canonical uuid), master (43 chars, 32 bytes)}`.
 * Returns null for anything else (bad format, wrong key, tampering, wrong lookup, bad payload).
 */
export async function openBox(iskBytes: Uint8Array, lookup: string, box: string): Promise<BoxPayload | null> {
  if (typeof box !== "string" || box.length > MAX_BOX || !BOX_RE.test(box)) return null;
  const raw = fromB64u(box.slice(2));
  if (!raw || raw.length < 12 + 16) return null;
  let plain: Uint8Array;
  try {
    const key = await boxKey(iskBytes, "decrypt");
    plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(0, 12), additionalData: boxAad(lookup) }, key, raw.slice(12)));
  } catch {
    return null;
  }
  try {
    const o = JSON.parse(fromUtf8(plain)) as unknown;
    if (!o || typeof o !== "object" || Array.isArray(o)) return null;
    const { v, space, master } = o as Record<string, unknown>;
    const sp = canonicalSpace(space);
    if (v !== 1 || !sp || !isMaster(master)) return null;
    return { space: sp, master };
  } catch {
    return null;
  } finally {
    plain.fill(0);
  }
}
