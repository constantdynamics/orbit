// Pairing codes (PROTOCOL §6.1).
//
// 8 symbols from ABCDEFGHJKLMNPQRSTUVWXYZ23456789 (no I, O, 0, 1), shown as XXXX-XXXX.
// Symbols 1–3 = lookup L (assigned by the SERVER in pair_open); symbols 4–8 = password PRS (drawn by A with
// getRandomValues, `byte & 31`: unbiased, because 256 is a multiple of 32).
// Input on B is normalised (uppercase, whitespace and dashes removed) and anything else is rejected locally,
// BEFORE any network call: no character mapping (an O is not silently read as a 0).
import { randomBytes } from "../bytes";

export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const LOOKUP_RE = /^[A-HJ-NP-Z2-9]{3}$/;
const CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;
/** Whitespace and the dash family (a pasted "K7PQ–M3TZ" with an en dash still works). */
const STRIP_RE = /[\s\-‐-―−]/g;

export type Code = Readonly<{ code: string; lookup: string; prs: string }>;

/** Normalise and validate typed or scanned input; null ⇒ "Een code heeft 8 tekens, zonder O, 0, I of 1." */
export function parseCode(input: unknown): Code | null {
  if (typeof input !== "string" || input.length > 64) return null;
  const code = input.toUpperCase().replace(STRIP_RE, "");
  if (!CODE_RE.test(code)) return null;
  return Object.freeze({ code, lookup: code.slice(0, 3), prs: code.slice(3) });
}

export const isLookup = (s: unknown): s is string => typeof s === "string" && LOOKUP_RE.test(s);

/** Five random password symbols (A's half of the code). */
export function randomPrs(): string {
  const bytes = randomBytes(5);
  let out = "";
  for (const b of bytes) out += CODE_ALPHABET[b & 31];
  bytes.fill(0);
  return out;
}

/** Display form "XXXX-XXXX" (other lengths are returned unchanged). */
export const formatCode = (code: string): string => (code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code);
