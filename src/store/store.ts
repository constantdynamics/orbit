// Central store (useSyncExternalStore-compatible). All writes go through
// `transact`, which stamps updatedAt, records an outbox entry per changed doc
// (for cloud sync) and, when asked, keeps the previous versions for Undo.
import type { MigrationReport } from "@/domain/migrate-v1";
import { emptyCollections } from "@/domain/seed";
import type { CollName, Collections, DocMeta, ISODateTime, Settings, SettingsDoc, TimerDoc, TimerState } from "@/domain/types";

export type SyncPhase = "off" | "idle" | "syncing" | "offline" | "error";
export type SyncInfo = { phase: SyncPhase; spaceId: string | null; lastSyncAt: number | null; error: string | null };

export type UndoEntry = { id: number; label: string; at: number; prev: { coll: CollName; id: string; doc: AnyDoc | undefined }[] };
export type Toast = { id: number; text: string; tone: "info" | "success" | "error"; at: number };

export type AppState = {
  hydrated: boolean;
  db: Collections;
  sync: SyncInfo;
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

export function getDoc(db: Collections, coll: CollName, id: string): AnyDoc | undefined {
  if (coll in META_COLL) return db.meta[coll as "settings" | "timer"] as AnyDoc;
  return (db[coll as DocColl] as Record<string, AnyDoc>)[id];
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
    if (coll in META_COLL) {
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
  }

  /** Insert or replace a doc (stamps updatedAt; createdAt kept or set). */
  put<T extends AnyDoc>(coll: CollName, doc: T): T {
    this.record(coll, doc.id);
    this.own(coll);
    const prev = getDoc(this.db, coll, doc.id);
    const next = { ...doc, createdAt: prev?.createdAt ?? doc.createdAt ?? this.now, updatedAt: this.now } as T;
    if (coll in META_COLL) (this.db.meta as Record<string, AnyDoc>)[coll] = next;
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
    sync: { phase: "off", spaceId: null, lastSyncAt: null, error: null },
    undo: null,
    toast: null,
    migration: null,
  }) as AppState;

  let state: AppState = SERVER;
  const listeners = new Set<() => void>();
  const commitHooks = new Set<(keys: OutboxKey[], prev: AppState, next: AppState) => void>();
  const notify = () => listeners.forEach((l) => l());

  function set(next: AppState) {
    if (next === state) return;
    state = next;
    notify();
  }

  return {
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

    hydrate(db: Collections, extra?: Partial<AppState>) {
      set({ ...state, ...extra, db, hydrated: true });
    },

    /** Run a write transaction. `undo` adds an Undo snackbar entry. */
    transact<R>(fn: (tx: Tx) => R, opts?: { undo?: string; toast?: string }): R {
      const tx = new Tx(state.db);
      const result = fn(tx);
      if (tx.touched.size === 0) {
        if (opts?.toast) set({ ...state, toast: { id: seq++, text: opts.toast, tone: "info", at: Date.now() } });
        return result;
      }
      const prev = state;
      const undo: UndoEntry | null = opts?.undo
        ? { id: seq++, label: opts.undo, at: Date.now(), prev: [...tx.touched.values()].map((t) => ({ coll: t.coll, id: t.id, doc: t.before })) }
        : state.undo;
      const toast = opts?.toast ? { id: seq++, text: opts.toast, tone: "info" as const, at: Date.now() } : state.toast;
      const next: AppState = { ...state, db: tx.db, undo, toast };
      state = next;
      const keys = [...tx.touched.keys()];
      commitHooks.forEach((h) => h(keys, prev, next));
      notify();
      return result;
    },

    undo() {
      const u = state.undo;
      if (!u) return;
      const tx = new Tx(state.db);
      for (const p of u.prev) tx.revert(p.coll, p.id, p.doc);
      const prev = state;
      const next: AppState = { ...state, db: tx.db, undo: null, toast: { id: seq++, text: "Ongedaan gemaakt", tone: "info", at: Date.now() } };
      state = next;
      const keys = [...tx.touched.keys()];
      commitHooks.forEach((h) => h(keys, prev, next));
      notify();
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
      set({ ...state, sync: { ...state.sync, ...partial } });
    },

    /**
     * Merge docs that came from the cloud: last-writer-wins on updatedAt.
     * Does not touch the outbox. Returns how many docs changed.
     */
    applyRemote(docs: { coll: CollName; doc: AnyDoc }[]): number {
      if (!docs.length) return 0;
      const tx = new Tx(state.db);
      let changed = 0;
      for (const { coll, doc } of docs) {
        const local = getDoc(tx.db, coll, doc.id);
        if (local && local.updatedAt >= doc.updatedAt) continue;
        // Write without re-stamping updatedAt: the remote version is kept verbatim.
        tx.own(coll);
        if (coll in META_COLL) (tx.db.meta as Record<string, AnyDoc>)[coll] = doc;
        else (tx.db[coll as DocColl] as Record<string, AnyDoc>)[doc.id] = doc;
        changed++;
      }
      if (changed) set({ ...state, db: tx.db });
      return changed;
    },

    /** Replace the whole db (e.g. "Gegevens importeren"). Marks nothing dirty. */
    replaceDb(db: Collections) {
      set({ ...state, db });
    },
  };
}
