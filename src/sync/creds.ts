// Pairing record in localStorage (PROTOCOL §5.2).
//
//   {v: 2, space, master, cursor, pairedAt, reader, known}
//
// Every write is compare-and-set against the (space, master) this engine
// loaded, so a second tab or PWA window can never resurrect a record another
// window removed or replaced ("changed-elsewhere").
import { KEYS } from "@/store/persist";
import { canonicalSpace, isMaster } from "./keys";

export type Creds = {
  v: 2;
  space: string;
  master: string;
  /** Pull cursor: the last per-space revision this device has seen. */
  cursor: number;
  pairedAt: string;
  /** READER at the time of the last full pull; lower than the build's READER ⇒ next cycle is a full pull. */
  reader: number;
  /**
   * KNOWN (codec.ts) at the time of the last full pull; lower than the build's KNOWN ⇒ next
   * cycle is a full pull (docs of collections an older build skipped are fetched again).
   * Missing in records of Orbit 2.1 ⇒ 0.
   */
  known: number;
};

export type CredsId = { space: string; master: string };
export type StoredCreds = Creds | null | "corrupt";

/** Minimal Storage surface (window.localStorage or a MemoryStorage in tests). */
export type KV = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const nonNegInt = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

/** Parse a raw stored value. `legacy` = a record of an older build (no v: 2) that must be dropped. */
export function parseCreds(raw: string | null): Creds | null | "corrupt" | "legacy" {
  if (raw === null) return null;
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return "corrupt";
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) return "corrupt";
  const r = o as Record<string, unknown>;
  if (r.v !== 2) {
    // A future build's record (v > 2) is not ours to delete.
    return typeof r.v === "number" && r.v > 2 ? "corrupt" : "legacy";
  }
  const space = canonicalSpace(r.space);
  if (!space || !isMaster(r.master)) return "corrupt";
  return {
    v: 2,
    space,
    master: r.master,
    // Non-secret fields are repaired instead of failing: cursor 0 / reader 0 just cause a full pull.
    cursor: nonNegInt(r.cursor) ? r.cursor : 0,
    pairedAt: typeof r.pairedAt === "string" ? r.pairedAt : "",
    reader: nonNegInt(r.reader) ? r.reader : 0,
    known: nonNegInt(r.known) ? r.known : 0,
  };
}

/** Load the record. A legacy record (the 2.0.0 test build stored {space, secret}) is deleted silently. */
export function loadCreds(storage: KV): StoredCreds {
  const p = parseCreds(storage.getItem(KEYS.sync));
  if (p === "legacy") {
    storage.removeItem(KEYS.sync);
    return null;
  }
  return p;
}

export const credsId = (c: CredsId | null | undefined): CredsId | null => (c ? { space: c.space, master: c.master } : null);

export function sameId(a: CredsId | null | "corrupt", b: CredsId | null | "corrupt"): boolean {
  if (a === null || b === null || a === "corrupt" || b === "corrupt") return a === b;
  return a.space === b.space && a.master === b.master;
}

/** The (space, master) identity of a raw stored value; legacy counts as absent. */
export function idOfRaw(raw: string | null): CredsId | null | "corrupt" {
  const p = parseCreds(raw);
  if (p === "legacy" || p === null) return null;
  if (p === "corrupt") return "corrupt";
  return credsId(p);
}

/**
 * Compare-and-set. Re-reads the stored record; only when its identity equals
 * `expect` (null = nothing stored) is `next` written (null = remove).
 * Returns false and writes nothing otherwise.
 */
export function saveCreds(storage: KV, next: Creds | null, expect: CredsId | null): boolean {
  const stored = idOfRaw(storage.getItem(KEYS.sync));
  if (!sameId(stored, expect)) return false;
  if (next) storage.setItem(KEYS.sync, JSON.stringify(next));
  else storage.removeItem(KEYS.sync);
  return true;
}

/** Remove a corrupt record (only if it is still the corrupt one). */
export function clearCorruptCreds(storage: KV): boolean {
  if (idOfRaw(storage.getItem(KEYS.sync)) !== "corrupt") return false;
  storage.removeItem(KEYS.sync);
  return true;
}

type StorageEventLike = { key: string | null; newValue: string | null };
type EventSource = {
  addEventListener(type: "storage", fn: (e: Event) => void): void;
  removeEventListener(type: "storage", fn: (e: Event) => void): void;
};

/**
 * Watch other windows' writes of the pairing record (`storage` events fire
 * only in OTHER documents). `cb` receives the new identity; cursor-only
 * changes give the same identity and are for the caller to ignore.
 */
export function watchCreds(target: EventSource, cb: (next: CredsId | null | "corrupt") => void): () => void {
  const fn = (ev: Event) => {
    const e = ev as unknown as StorageEventLike;
    if (e.key !== null && e.key !== KEYS.sync) return;
    cb(e.key === null ? null : idOfRaw(e.newValue));
  };
  target.addEventListener("storage", fn);
  return () => target.removeEventListener("storage", fn);
}
