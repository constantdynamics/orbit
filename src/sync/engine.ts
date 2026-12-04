// Cloud sync engine: pushes the outbox (debounced), pulls by server revision
// (with a small overlap so a late-committing write is never skipped), merges
// last-writer-wins per document. Works offline; catches up when back online.
import { newSecret } from "@/domain/ids";
import { normalizeSettings } from "@/domain/seed";
import type { CollName, Settings } from "@/domain/types";
import { KEYS, write } from "@/store/persist";
import { getDoc, type AnyDoc, type OutboxKey, type Store } from "@/store/store";
import { api, SyncError, type WireDoc } from "./rpc";

export type Creds = { space: string; secret: string; cursor: number; lastFull: number; pairedAt: string };

const COLLS = new Set<CollName>(["tasks", "lists", "categories", "moments", "exceptions", "prepChecks", "dayPlans", "sessions", "settings", "timer"]);
const OVERLAP = 100;
const FULL_EVERY = 24 * 3_600_000;
const POLL_MS = 45_000;

function readCreds(): Creds | null {
  try {
    const raw = localStorage.getItem(KEYS.sync);
    const c = raw ? (JSON.parse(raw) as Creds) : null;
    return c?.space && c?.secret ? c : null;
  } catch {
    return null;
  }
}

function toDoc(w: WireDoc): { coll: CollName; doc: AnyDoc } | null {
  if (!COLLS.has(w.coll as CollName) || !w.data || typeof w.data !== "object") return null;
  const data = w.data as AnyDoc;
  let doc: AnyDoc = { ...data, id: w.id, updatedAt: w.updated_at, deletedAt: w.deleted ? data.deletedAt ?? w.updated_at : null };
  if (w.coll === "settings") doc = { ...doc, ...normalizeSettings(doc as Partial<Settings>) };
  return { coll: w.coll as CollName, doc };
}

export function createSync(store: Store, outbox: Set<OutboxKey>, persistOutbox: () => void) {
  let creds = readCreds();
  let pushTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let busy: Promise<void> | null = null;
  let again = false;
  let started = false;

  const saveCreds = () => {
    if (creds) write(KEYS.sync, creds);
    else localStorage.removeItem(KEYS.sync);
  };

  async function push() {
    if (!creds) return;
    while (outbox.size) {
      const keys = [...outbox].slice(0, 300);
      const db = store.getState().db;
      const docs: (WireDoc & { key: OutboxKey })[] = [];
      for (const key of keys) {
        const slash = key.indexOf("/");
        const coll = key.slice(0, slash) as CollName;
        const id = key.slice(slash + 1);
        const d = getDoc(db, coll, id);
        if (!d || !COLLS.has(coll)) {
          outbox.delete(key);
          continue;
        }
        docs.push({ key, coll, id, updated_at: d.updatedAt, deleted: !!d.deletedAt, data: d });
      }
      if (docs.length) {
        await api.push(creds.space, creds.secret, docs.map(({ key: _k, ...w }) => w));
      }
      // Only clear entries that were not edited again while we were pushing.
      const after = store.getState().db;
      for (const d of docs) {
        const cur = getDoc(after, d.coll as CollName, d.id);
        if (!cur || cur.updatedAt === d.updated_at) outbox.delete(d.key);
      }
      persistOutbox();
      if (docs.length === 0) break;
    }
  }

  async function pull(full: boolean) {
    if (!creds) return;
    let since = full ? 0 : Math.max(0, creds.cursor - OVERLAP);
    for (let page = 0; page < 200; page++) {
      const res = await api.pull(creds.space, creds.secret, since);
      const docs = res.docs.map(toDoc).filter((x): x is NonNullable<typeof x> => !!x);
      // Never let a remote doc overwrite a local edit that is still waiting to be pushed.
      store.applyRemote(docs.filter((d) => !outbox.has(`${d.coll}/${d.doc.id}` as OutboxKey)));
      since = Math.max(since, res.rev);
      if (!res.more) break;
    }
    creds = { ...creds, cursor: Math.max(creds.cursor, since), lastFull: full ? Date.now() : creds.lastFull };
    saveCreds();
  }

  async function cycle(forceFull = false) {
    if (!creds) {
      store.setSync({ phase: "off", spaceId: null });
      return;
    }
    if (busy) {
      again = true;
      return busy;
    }
    busy = (async () => {
      store.setSync({ phase: "syncing", spaceId: creds!.space, error: null });
      try {
        await push();
        await pull(forceFull || Date.now() - creds!.lastFull > FULL_EVERY);
        store.setSync({ phase: "idle", lastSyncAt: Date.now(), error: null });
      } catch (e) {
        if (e instanceof SyncError && e.kind === "network") store.setSync({ phase: "offline", error: null });
        else if (e instanceof SyncError && e.kind === "auth") store.setSync({ phase: "error", error: "Deze koppeling werkt niet meer. Koppel opnieuw." });
        else store.setSync({ phase: "error", error: e instanceof Error ? e.message : "Synchroniseren mislukt" });
      } finally {
        busy = null;
        if (again) {
          again = false;
          void cycle();
        }
      }
    })();
    return busy;
  }

  function schedulePush(delay = 1500) {
    if (!creds) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => void cycle(), delay);
  }

  function markAllDirty() {
    const db = store.getState().db;
    for (const coll of ["tasks", "lists", "categories", "moments", "exceptions", "prepChecks", "dayPlans", "sessions"] as const) {
      for (const id of Object.keys(db[coll])) outbox.add(`${coll}/${id}`);
    }
    outbox.add("settings/settings");
    outbox.add("timer/timer");
    persistOutbox();
  }

  function start() {
    if (started || typeof window === "undefined") return;
    started = true;
    const wake = () => document.visibilityState === "visible" && void cycle();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("online", () => void cycle());
    pollTimer = setInterval(() => document.visibilityState === "visible" && void cycle(), POLL_MS);
    void cycle();
  }

  return {
    start,
    schedulePush,
    syncNow: () => cycle(),
    get creds() {
      return creds;
    },

    /** First device: create a new space and upload everything. */
    async createSpace() {
      const secret = newSecret(32);
      const space = await api.createSpace(secret);
      creds = { space, secret, cursor: 0, lastFull: 0, pairedAt: new Date().toISOString() };
      saveCreds();
      markAllDirty();
      await cycle(true);
      return creds;
    },

    /** Join an existing space (from QR or code); local and cloud data are merged. */
    async join(space: string, secret: string) {
      await api.pull(space, secret, 0, 1); // validates the key
      creds = { space, secret, cursor: 0, lastFull: 0, pairedAt: new Date().toISOString() };
      saveCreds();
      markAllDirty();
      await cycle(true);
      return creds;
    },

    async redeemCode(code: string) {
      const r = await api.redeemCode(code);
      return this.join(r.space, r.secret);
    },

    async makeCode() {
      if (!creds) throw new Error("Nog niet gekoppeld");
      return api.makeCode(creds.space, creds.secret);
    },

    /** Stop syncing on this device. Optionally delete the cloud copy (all devices). */
    async leave(wipeCloud = false) {
      if (creds && wipeCloud) await api.deleteSpace(creds.space, creds.secret);
      creds = null;
      saveCreds();
      store.setSync({ phase: "off", spaceId: null, lastSyncAt: null, error: null });
    },

    stop() {
      if (pollTimer) clearInterval(pollTimer);
      if (pushTimer) clearTimeout(pushTimer);
    },
  };
}

export type SyncEngine = ReturnType<typeof createSync>;
