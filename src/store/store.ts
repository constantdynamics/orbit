// Central store (useSyncExternalStore-compatible). All writes go through
// `transact`, which stamps updatedAt, records an outbox entry per changed doc
// (for cloud sync) and, when asked, keeps the previous versions for Undo.
import type { MigrationReport } from "@/domain/migrate-v1";
import { emptyCollections } from "@/domain/seed";
import type { CollName, Collections, DocMeta, ISODateTime, Settings, SettingsDoc, TimerDoc, TimerState } from "@/domain/types";
import type { SyncErrorKind } from "@/sync/errors";
import { DEVICE_DEFAULTS, type DeviceLocal, overlayDevice, splitSettingsPatch } from "./device";

export type SyncPhase = "off" | "idle" | "syncing" | "offline" | "error";
export type TooLargeItem = { coll: CollName; id: string; title: string };
export type SyncInfo = {
  phase: SyncPhase;
  spaceId: string | null;
  lastSyncAt: number | null;
  /** Typed error of the last cycle or action; the UI shows dutch(errorKind), never raw text. */
  errorKind: SyncErrorKind | null;
  /** Creds exist on this device (also while starting and in an error state). */
  paired: boolean;
  /** Creds exist but the keys are still being derived (treat as paired). */
  starting: boolean;
  /** Server rows that could not be read (not counting newer-format ones). */
  skipped: number;
  /** Some rows were written by a newer Orbit ("Werk deze app bij"). */
  newerFormat: boolean;
  /** Docs too large to sync (they stay queued). */
  tooLarge: TooLargeItem[];
  /** Docs the server rejected as invalid. */
  unsynced: number;
};

export const SYNC_OFF: SyncInfo = Object.freeze({
  phase: "off",
  spaceId: null,
  lastSyncAt: null,
  errorKind: null,
  paired: false,
  starting: false,
  skipped: 0,
  newerFormat: false,
  tooLarge: [],
  unsynced: 0,
}) as SyncInfo;

export type UndoEntry = { id: number; label: string; at: number; prev: { coll: CollName; id: string; doc: AnyDoc | undefined }[] };
export type Toast = { id: number; text: string; tone: "info" | "success" | "error"; at: number };

export type AppState = {
  hydrated: boolean;
  db: Collections;
  sync: SyncInfo;
  /** Device-local settings, overlaid on db.meta.settings (never synced). */
  device: DeviceLocal;
  undo: UndoEntry | null;
  toast: Toast | null;
  /** One-time v1 → v2 report, shown until dismissed. */
  migration: MigrationReport | null;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyDoc = DocMeta & Record<string, any>;
export type OutboxKey = `${CollName}/${string}`;

type DocColl = Exclude<keyof Collections, "meta">;
const META_COLL: Record<"settings" | "timer", true> = { settings: true, timer: true };
const isMeta = (coll: CollName): coll is "settings" | "timer" => coll in META_COLL;

export function getDoc(db: Collections, coll: CollName, id: string): AnyDoc | undefined {
  if (isMeta(coll)) return db.meta[coll] as AnyDoc;
  return (db[coll as DocColl] as Record<string, AnyDoc>)[id];
}

/**
 * The next updatedAt for a doc: max(now, prev + 1 ms), so a later local edit
 * always beats the version it was based on, even with clock skew (§5.5).
 * `floor` (skip repair) additionally forces it past another timestamp.
 */
export function nextStamp(now: ISODateTime, prev?: string | null, floor?: string | null): ISODateTime {
  let t = Date.parse(now);
  for (const x of [prev, floor]) {
    const p = x ? Date.parse(x) : NaN;
    if (Number.isFinite(p) && p + 1 > t) t = p + 1;
  }
  return t === Date.parse(now) ? now : new Date(t).toISOString();
}

/** db with this device's local settings overlaid (same object when nothing differs). */
function withDevice(db: Collections, d: DeviceLocal): Collections {
  const s = overlayDevice(db.meta.settings, d);
  return s === db.meta.settings ? db : { ...db, meta: { ...db.meta, settings: s } };
}

export class Tx {
  readonly now: ISODateTime;
  private copied = new Set<string>();
  readonly touched = new Map<OutboxKey, { coll: CollName; id: string; before: AnyDoc | undefined }>();

  constructor(public db: Collections, now = new Date()) {
    this.now = now.toISOString();
  }

  /** Copy-on-write: make `coll` safe to mutate inside this transaction. */
  own(coll: CollName) {
    if (isMeta(coll)) {
      if (!this.copied.has("meta")) {
        this.db = { ...this.db, meta: { ...this.db.meta } };
        this.copied.add("meta");
      }
      return;
    }
    if (!this.copied.has(coll)) {
      this.db = { ...this.db, [coll]: { ...(this.db[coll as DocColl] as object) } };
      this.copied.add(coll);
    }
  }

  get<T extends AnyDoc>(coll: CollName, id: string): T | undefined {
    return getDoc(this.db, coll, id) as T | undefined;
  }

  private record(coll: CollName, id: string) {
    const key = `${coll}/${id}` as OutboxKey;
    if (!this.touched.has(key)) this.touched.set(key, { coll, id, before: getDoc(this.db, coll, id) });
    return this.touched.get(key)!;
  }

  /**
   * Insert or replace a doc. Stamps updatedAt = max(now, before + 1 ms) where
   * `before` is the version this transaction started from; createdAt kept or set.
   * `opts.after` forces the stamp past that timestamp too (skip repair).
   */
  put<T extends AnyDoc>(coll: CollName, doc: T, opts: { after?: string } = {}): T {
    const rec = this.record(coll, doc.id);
    this.own(coll);
    const prev = getDoc(this.db, coll, doc.id);
    const next = {
      ...doc,
      createdAt: prev?.createdAt ?? doc.createdAt ?? this.now,
      updatedAt: nextStamp(this.now, rec.before?.updatedAt, opts.after),
    } as T;
    if (isMeta(coll)) (this.db.meta as Record<string, AnyDoc>)[coll] = next;
    else (this.db[coll as DocColl] as Record<string, AnyDoc>)[doc.id] = next;
    return next;
  }

  patch<T extends AnyDoc>(coll: CollName, id: string, partial: Partial<T>): T | undefined {
    const prev = this.get<T>(coll, id);
    if (!prev) return undefined;
    return this.put(coll, { ...prev, ...partial, id });
  }

  /** Soft delete (tombstone) — restorable from the trash for 30 days. */
  remove(coll: CollName, id: string): void {
    const prev = this.get(coll, id);
    if (!prev || prev.deletedAt) return;
    this.put(coll, { ...prev, deletedAt: this.now });
  }

  restore(coll: CollName, id: string): void {
    const prev = this.get(coll, id);
    if (!prev || !prev.deletedAt) return;
    this.put(coll, { ...prev, deletedAt: null });
  }

  /** Re-instate an exact previous version (undo). Missing ⇒ tombstone the current one. */
  revert(coll: CollName, id: string, doc: AnyDoc | undefined): void {
    if (doc) this.put(coll, doc);
    else this.remove(coll, id);
  }

  settings(): Settings {
    return this.db.meta.settings;
  }

  setSettings(partial: Partial<Settings>): SettingsDoc {
    return this.put("settings", { ...this.db.meta.settings, ...partial });
  }

  setTimer(timer: TimerState | null): TimerDoc {
    return this.put("timer", { ...this.db.meta.timer, timer });
  }
}

export type Store = ReturnType<typeof createStore>;

let seq = 1;

export function createStore() {
  const SERVER: AppState = Object.freeze({
    hydrated: false,
    db: emptyCollections(),
    sync: SYNC_OFF,
    device: DEVICE_DEFAULTS,
    undo: null,
    toast: null,
    migration: null,
  }) as AppState;

  let state: AppState = SERVER;
  const listeners = new Set<() => void>();
  const commitHooks = new Set<(keys: OutboxKey[], prev: AppState, next: AppState) => void>();
  const deviceHooks = new Set<(d: DeviceLocal) => void>();
  const notify = () => listeners.forEach((l) => l());

  function set(next: AppState) {
    if (next === state) return;
    state = next;
    notify();
  }

  function commit(tx: Tx, extra: Partial<AppState>) {
    const prev = state;
    // Device-local settings fields are not writable through a transaction.
    const db = tx.touched.has("settings/settings") ? withDevice(tx.db, state.device) : tx.db;
    const next: AppState = { ...state, ...extra, db };
    state = next;
    const keys = [...tx.touched.keys()];
    commitHooks.forEach((h) => h(keys, prev, next));
    notify();
  }

  const api = {
    getState: () => state,
    getServerSnapshot: () => SERVER,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    /** Called after every local write with the changed doc keys. */
    onCommit(hook: (keys: OutboxKey[], prev: AppState, next: AppState) => void) {
      commitHooks.add(hook);
      return () => commitHooks.delete(hook);
    },
    /** Called when the device-local settings change (persist them). */
    onDevice(hook: (d: DeviceLocal) => void) {
      deviceHooks.add(hook);
      return () => deviceHooks.delete(hook);
    },

    hydrate(db: Collections, extra?: Partial<AppState>) {
      const device = extra?.device ?? state.device;
      set({ ...state, ...extra, device, db: withDevice(db, device), hydrated: true });
    },

    /** Run a write transaction. `undo` adds an Undo snackbar entry. */
    transact<R>(fn: (tx: Tx) => R, opts?: { undo?: string; toast?: string }): R {
      const tx = new Tx(state.db);
      const result = fn(tx);
      if (tx.touched.size === 0) {
        if (opts?.toast) set({ ...state, toast: { id: seq++, text: opts.toast, tone: "info", at: Date.now() } });
        return result;
      }
      const undo: UndoEntry | null = opts?.undo
        ? { id: seq++, label: opts.undo, at: Date.now(), prev: [...tx.touched.values()].map((t) => ({ coll: t.coll, id: t.id, doc: t.before })) }
        : state.undo;
      const toast = opts?.toast ? { id: seq++, text: opts.toast, tone: "info" as const, at: Date.now() } : state.toast;
      commit(tx, { undo, toast });
      return result;
    },

    undo() {
      const u = state.undo;
      if (!u) return;
      const tx = new Tx(state.db);
      for (const p of u.prev) tx.revert(p.coll, p.id, p.doc);
      commit(tx, { undo: null, toast: { id: seq++, text: "Ongedaan gemaakt", tone: "info", at: Date.now() } });
    },

    /**
     * Change settings. Device-local fields (onboarded, notify.enabled) go to
     * device storage and never stamp the synced doc; the rest is written only
     * when it really changes.
     */
    updateSettings(patch: Partial<Settings>) {
      const { device, synced } = splitSettingsPatch(state.db.meta.settings, patch);
      if (Object.keys(device).length) api.setDevice(device);
      if (Object.keys(synced).length) api.transact((tx) => tx.setSettings(synced));
    },

    /** Update device-local settings: no stamp, no outbox entry. */
    setDevice(partial: Partial<DeviceLocal>) {
      const device = { ...state.device, ...partial };
      if (device.onboarded === state.device.onboarded && device.notifyEnabled === state.device.notifyEnabled) return;
      set({ ...state, device, db: withDevice(state.db, device) });
      deviceHooks.forEach((h) => h(device));
    },

    dismissUndo(id?: number) {
      if (state.undo && (id === undefined || state.undo.id === id)) set({ ...state, undo: null });
    },

    toast(text: string, tone: Toast["tone"] = "info") {
      set({ ...state, toast: { id: seq++, text, tone, at: Date.now() } });
    },

    dismissToast(id?: number) {
      if (state.toast && (id === undefined || state.toast.id === id)) set({ ...state, toast: null });
    },

    dismissMigration() {
      set({ ...state, migration: null });
    },

    setSync(partial: Partial<SyncInfo>) {
      const cur = state.sync;
      if ((Object.keys(partial) as (keyof SyncInfo)[]).every((k) => cur[k] === partial[k])) return;
      set({ ...state, sync: { ...cur, ...partial } });
    },

    /**
     * Merge docs that came from the cloud: last-writer-wins on updatedAt. An
     * exact tie adopts the remote copy (the server copy is canonical, so all
     * devices converge). A remote content-free tombstone (`purged`) removes the
     * local doc. Does not touch the outbox. Returns how many docs changed.
     */
    applyRemote(docs: { coll: CollName; doc: AnyDoc }[]): number {
      if (!docs.length) return 0;
      const tx = new Tx(state.db);
      let changed = 0;
      for (const { coll, doc } of docs) {
        const local = getDoc(tx.db, coll, doc.id);
        if (local && local.updatedAt > doc.updatedAt) continue;
        if (doc.purged) {
          if (isMeta(coll)) continue; // singletons are never purged
          if (!local) continue;
          // The same deletion (exact tie) that this device sent content-free because it was too large: keep the
          // local tombstone, so the trash still has its content until housekeep purges it.
          if (local.deletedAt && !local.purged && local.updatedAt === doc.updatedAt) continue;
          tx.own(coll);
          delete (tx.db[coll as DocColl] as Record<string, AnyDoc>)[doc.id];
          changed++;
          continue;
        }
        const next = coll === "settings" ? (overlayDevice(doc as SettingsDoc, state.device) as AnyDoc) : doc;
        if (local && local.updatedAt === next.updatedAt && JSON.stringify(local) === JSON.stringify(next)) continue;
        // Write without re-stamping updatedAt: the remote version is kept verbatim.
        tx.own(coll);
        if (isMeta(coll)) (tx.db.meta as Record<string, AnyDoc>)[coll] = next;
        else (tx.db[coll as DocColl] as Record<string, AnyDoc>)[doc.id] = next;
        changed++;
      }
      if (changed) set({ ...state, db: tx.db });
      return changed;
    },

    /** Replace the whole db (e.g. "Gegevens importeren"). Marks nothing dirty. */
    replaceDb(db: Collections) {
      set({ ...state, db: withDevice(db, state.device) });
    },
  };
  return api;
}
