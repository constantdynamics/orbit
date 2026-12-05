// Byte helpers for the E2E sync (PROTOCOL §2). Base64url is RFC 4648 §5 WITHOUT
// padding, decoded strictly: alphabet only, exact length when one is expected,
// and canonical (non-zero trailing bits are rejected). Invalid input never
// decodes "best effort": the decoders return null.

const ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const LOOKUP = (() => {
  const t = new Int16Array(128).fill(-1);
  for (let i = 0; i < ALPHA.length; i++) t[ALPHA.charCodeAt(i)] = i;
  return t;
})();
const B64U_RE = /^[A-Za-z0-9_-]*$/;

/** Number of base64url characters (no padding) for `bytes` bytes: 12→16, 16→22, 32→43, 64→86. */
export const b64uLength = (bytes: number): number => Math.ceil((bytes * 4) / 3);

export function toB64u(u: Uint8Array): string {
  let out = "";
  let i = 0;
  for (; i + 2 < u.length; i += 3) {
    const n = (u[i] << 16) | (u[i + 1] << 8) | u[i + 2];
    out += ALPHA[(n >> 18) & 63] + ALPHA[(n >> 12) & 63] + ALPHA[(n >> 6) & 63] + ALPHA[n & 63];
  }
  const rest = u.length - i;
  if (rest === 1) {
    const n = u[i] << 16;
    out += ALPHA[(n >> 18) & 63] + ALPHA[(n >> 12) & 63];
  } else if (rest === 2) {
    const n = (u[i] << 16) | (u[i + 1] << 8);
    out += ALPHA[(n >> 18) & 63] + ALPHA[(n >> 12) & 63] + ALPHA[(n >> 6) & 63];
  }
  return out;
}

/**
 * Strict, canonical base64url decode. `bytes` (optional) is the exact expected
 * decoded length. Returns null for anything that is not the canonical encoding.
 */
export function fromB64u(s: unknown, bytes?: number): Uint8Array<ArrayBuffer> | null {
  if (typeof s !== "string" || !B64U_RE.test(s)) return null;
  if (s.length % 4 === 1) return null;
  const len = Math.floor((s.length * 3) / 4);
  if (bytes !== undefined && (len !== bytes || s.length !== b64uLength(bytes))) return null;
  const out = new Uint8Array(len);
  let o = 0;
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < s.length; i++) {
    acc = (acc << 6) | LOOKUP[s.charCodeAt(i)];
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 255;
      acc &= (1 << bits) - 1;
    }
  }
  // Canonical: the leftover bits (2 or 4) must be zero.
  if (acc !== 0) return null;
  return out;
}

const encoder = new TextEncoder();
const strictDecoder = new TextDecoder("utf-8", { fatal: true });

export function utf8(s: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(s) as Uint8Array<ArrayBuffer>;
}

/** Strict UTF-8 decode (throws a TypeError on invalid bytes). */
export function fromUtf8(u: Uint8Array): string {
  return strictDecoder.decode(u);
}

export function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Cryptographically secure random bytes. No fallback: throws when getRandomValues is missing. */
export function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(n);
  crypto.getRandomValues(out);
  return out;
}

/** A fresh copy backed by its own ArrayBuffer (WebCrypto's BufferSource type wants that). */
export function own(u: Uint8Array): Uint8Array<ArrayBuffer> {
  return new Uint8Array(u);
}
