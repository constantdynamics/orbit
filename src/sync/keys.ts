// Keys and sessions (PROTOCOL §2, §5.1).
//
//   M (master, 32 random bytes, base64url 43 chars) never leaves the device:
//   not to the server, not into a URL, QR code or log.
//   base = HKDF(M); bits(label) = HKDF-SHA-256(salt "orbit2/v1", info label, 256 bits)
//   auth = b64u(bits("auth"))   — the only thing the server sees (it stores sha256(auth))
//   enc  = AES-256-GCM key from bits("data")
//   name = HMAC-SHA-256 key (256-bit, explicit length) from bits("name")
import { fromB64u, randomBytes, toB64u, utf8 } from "./bytes";

/** Highest blob format this build can read (§3). */
export const READER = 1;

export type Keys = Readonly<{ auth: string; enc: CryptoKey; name: CryptoKey }>;

/** Immutable snapshot every cycle captures; `epoch` invalidates it on join/leave/rotate. */
export type Session = Readonly<{ epoch: number; space: string; master: string; auth: string; enc: CryptoKey; name: CryptoKey }>;

const SPACE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The space id in canonical lowercase 8-4-4-4-12 form, or null. No case folding: anything else is rejected. */
export function canonicalSpace(s: unknown): string | null {
  return typeof s === "string" && SPACE_RE.test(s) ? s : null;
}

/** A master is exactly 43 canonical base64url chars decoding to 32 bytes. */
export function isMaster(s: unknown): s is string {
  return fromB64u(s, 32) !== null;
}

let available: boolean | null = null;
/**
 * WebCrypto + secure randomness + BigInt (for CPace), computed once (§6.8).
 * `isSecureContext` is only defined in browsers; elsewhere (Node/vitest) it counts as secure.
 */
export function cryptoAvailable(): boolean {
  if (available === null) {
    const g = globalThis as { isSecureContext?: boolean; crypto?: Crypto };
    available =
      g.isSecureContext !== false &&
      !!g.crypto?.subtle &&
      typeof g.crypto.getRandomValues === "function" &&
      typeof BigInt === "function";
  }
  return available;
}

/** A fresh master secret (createSpace and rotate ALWAYS draw a new one). */
export function newMaster(): string {
  return toB64u(randomBytes(32));
}

const memo = new Map<string, Promise<Keys>>();

async function derive(master: string): Promise<Keys> {
  const raw = fromB64u(master, 32);
  if (!raw) throw new TypeError("invalid master");
  const subtle = crypto.subtle;
  const base = await subtle.importKey("raw", raw, "HKDF", false, ["deriveBits"]);
  const bits = async (label: string) =>
    subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: utf8("orbit2/v1"), info: utf8(label) }, base, 256);
  const [a, d, n] = await Promise.all([bits("auth"), bits("data"), bits("name")]);
  const [enc, name] = await Promise.all([
    subtle.importKey("raw", d, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]),
    subtle.importKey("raw", n, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign"]),
  ]);
  return Object.freeze({ auth: toB64u(new Uint8Array(a)), enc, name });
}

/** Derived keys for a master, memoised by the master string (a failed derivation is not cached). */
export function keysFor(master: string): Promise<Keys> {
  let p = memo.get(master);
  if (!p) {
    p = derive(master);
    memo.set(master, p);
    p.catch(() => memo.delete(master));
  }
  return p;
}

/** Drop a master from the memo (after leave/rotate). */
export function forgetKeys(master: string): void {
  memo.delete(master);
}

export function makeSession(space: string, master: string, keys: Keys, epoch: number): Session {
  return Object.freeze({ epoch, space, master, auth: keys.auth, enc: keys.enc, name: keys.name });
}

/** Derive a session; rejects (TypeError) on a non-canonical space or master. */
export async function deriveSession(space: string, master: string, epoch: number): Promise<Session> {
  if (!canonicalSpace(space)) throw new TypeError("invalid space");
  return makeSession(space, master, await keysFor(master), epoch);
}

/** The same session bound to another epoch (keys are reused). */
export function rebind(s: Session, epoch: number): Session {
  return s.epoch === epoch ? s : Object.freeze({ ...s, epoch });
}
