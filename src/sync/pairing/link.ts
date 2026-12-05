// Pairing links (PROTOCOL §6.1). The QR code is just a link carrying the one-time code:
//   ${PUBLIC_URL}/#/koppel?c=<8 symbols>
// Scanning it with a phone camera opens Orbit's koppel screen; the in-app scanner reads the same link (or a
// bare code). The master key is never in a link. Old v1 links (#/koppel?s=…&k=…) only get the
// "verouderd" message.
//
// Boot: captureKoppelLink() reads `c` into memory and replaces the hash by "#/koppel" BEFORE the first render
// (router.ts calls it when its module loads and on every hash change), so the code never stays in the address
// bar or the history. The koppel screen then asks "Dit apparaat koppelen?" and only an explicit tap pairs.
import { type Code, parseCode } from "./code";

export const PUBLIC_URL = (process.env.NEXT_PUBLIC_PUBLIC_URL || "https://constantdynamics.github.io/orbit").replace(/\/+$/, "");

export const pairLink = (code: string): string => `${PUBLIC_URL}/#/koppel?c=${code}`;

/** What a koppel link, a scan or the koppel route asks for. */
export type KoppelRequest = { kind: "code"; code: Code } | { kind: "invalid" } | { kind: "outdated" };

const KOPPEL_HASH_RE = /^#\/?koppel(?:\/)?(?:\?(.*))?$/;

/** The query of a "#/koppel?…" hash, or null when the hash is not a koppel route. */
function koppelQuery(hash: string): URLSearchParams | null {
  const m = KOPPEL_HASH_RE.exec(hash);
  return m ? new URLSearchParams(m[1] ?? "") : null;
}

function fromQuery(q: URLSearchParams): KoppelRequest | null {
  const c = q.get("c");
  if (c !== null) {
    const code = parseCode(c);
    return code ? { kind: "code", code } : { kind: "invalid" };
  }
  if (q.has("s") || q.has("k")) return { kind: "outdated" };
  return null;
}

/**
 * Interpret scanned text: a koppel link (any origin; only the code is used, nothing is opened) or a bare
 * code with or without the dash. Anything else is "invalid".
 */
export function parseScanned(text: unknown): KoppelRequest {
  if (typeof text !== "string") return { kind: "invalid" };
  const raw = text.trim();
  const bare = parseCode(raw);
  if (bare) return { kind: "code", code: bare };
  const hashAt = raw.indexOf("#");
  if (hashAt < 0) return { kind: "invalid" };
  const q = koppelQuery(raw.slice(hashAt));
  return (q && fromQuery(q)) || { kind: "invalid" };
}

// ---- the pending koppel request (memory only) ----------------------------------------------------------

let pending: KoppelRequest | null = null;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());

export const pendingKoppel = (): KoppelRequest | null => pending;

export function setPendingKoppel(r: KoppelRequest | null): void {
  if (pending === r) return;
  pending = r;
  emit();
}

export function subscribeKoppel(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

type Loc = { hash: string };
type Hist = { replaceState(data: unknown, unused: string, url?: string | URL | null): void };

/**
 * If the location is "#/koppel?…": keep the request in memory and strip the query from the URL with
 * history.replaceState(null, "", "#/koppel"). Returns true when something was captured.
 */
export function captureKoppelLink(loc: Loc | undefined = typeof window === "undefined" ? undefined : window.location, hist: Hist | undefined = typeof window === "undefined" ? undefined : window.history): boolean {
  if (!loc || !hist) return false;
  const q = koppelQuery(loc.hash);
  if (!q || !q.toString()) return false;
  const req = fromQuery(q);
  hist.replaceState(null, "", "#/koppel");
  if (req) setPendingKoppel(req);
  return !!req;
}
