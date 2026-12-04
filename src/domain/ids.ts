// Collision-safe ids for synced docs: prefix + 12 random base-36 chars (~62 bits).
const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

function randomChars(n: number): string {
  let out = "";
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint8Array(n);
    crypto.getRandomValues(buf);
    for (const b of buf) out += ALPHABET[b % 36];
    return out;
  }
  for (let i = 0; i < n; i++) out += ALPHABET[Math.floor(Math.random() * 36)];
  return out;
}

export function newId(prefix: string): string {
  return `${prefix}-${randomChars(12)}`;
}

/** Long random secret (base-36), e.g. for a sync space key. */
export function newSecret(length = 32): string {
  return randomChars(length);
}

export function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  const h = randomChars(32).replace(/[g-z]/g, (c) => ALPHABET[c.charCodeAt(0) % 16]);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
