// E2E sync engine (PROTOCOL §5).
//
// The engine works on an immutable Session {epoch, space, master, auth, enc,
// name}. Every cycle captures ONE session and, after every await, checks that
// its epoch is still current; a stale cycle drops all its results (no store,
// creds, cursor or registry writes, no next RPC). join/leave/rotate/createSpace
// run as exclusive operations: epoch++, abort the running cycle, await it,
// swap creds and keys together, then start a NEW cycle.
//
// Cycle: push the outbox (per-item results) → pull pages since the cursor
// (each doc opened on its own; unreadable rows go to the skips registry and
// never block the cursor) → optional full pull (after `stale`, or when this
// build reads a newer format than the last full pull) → P2 skip repair.
//
// Creds are written compare-and-set and other windows are watched through
// `storage` events: any change of (space, master) by another window stops
// this engine with "changed-elsewhere" (it never writes again).
import { normalizeSettings } from "@/domain/seed";
import type { CollName, Collections, Settings, SettingsDoc } from "@/domain/types";
import { stripDevice } from "@/store/device";
import { type AnyDoc, getDoc, type OutboxKey, type Store, SYNC_OFF, type SyncInfo } from "@/store/store";
import { isColl, MAX_BLOB, open as openWire, opaqueKey, type Opened, type PulledDoc, seal, TS_RE, type WireDoc } from "./codec";
import { type Creds, credsId, type CredsId, clearCorruptCreds, type KV, loadCreds, sameId, saveCreds, watchCreds } from "./creds";
import { SyncError, type SyncErrorKind, toSyncError } from "./errors";
import { canonicalSpace, cryptoAvailable, forgetKeys, isMaster, type Keys, keysFor, makeSession, newMaster, READER, rebind, type Session } from "./keys";
import { type ItemRef, Registries, type Skip } from "./registries";
import { abortError, isAbortError, type PushResult, type Transport } from "./transport";

export const PULL_PAGE = 500;
export const PUSH_MAX_ITEMS = 500;
export const PUSH_MAX_BYTES = 512 * 1024;
export const POLL_MS = 45_000;
export const PUSH_DELAY_MS = 1_500;

const DOC_COLLS = ["tasks", "lists", "categories", "moments", "exceptions", "prepChecks", "dayPlans", "sessions"] as const;

type Listenable = {
  addEventListener(type: string, fn: (e: Event) => void): void;
  removeEventListener(type: string, fn: (e: Event) => void): void;
};

/** Browser hooks; all optional (tests run without them). */
export type SyncEnv = {
  /** Receives "storage", "focus" and "online" (window). */
  window?: Listenable;
  /** visibilitychange + visibilityState (document). Enables the 45 s poll. */
  document?: Listenable & { readonly visibilityState: string };
  /** navigator.onLine; rotate() requires online. */
  online?: () => boolean;
};

export type SyncDeps = {
  store: Store;
  outbox: Set<OutboxKey>;
  persistOutbox: () => void;
  storage: KV;
  transport: Transport;
  env?: SyncEnv;
  now?: () => number;
  /** Highest blob format this build reads (tests simulate a READER bump). */
  reader?: number;
  /** Doc opener (tests inject one that understands a newer format). */
  open?: (s: Session, w: PulledDoc) => Promise<Opened>;
  cryptoOk?: () => boolean;
  pollMs?: number;
  pushDelayMs?: number;
};

export type JoinPreview = {
  space: string;
  /** Live (not deleted) docs: tasks, moments (= afspraken/blokken) and lists. */
  counts: { tasks: number; moments: number; lists: number };
  /** Up to 5 live list names, in list order. */
  listNames: string[];
  /** Latest updated_at among the readable docs. */
  latest: string | null;
  /** Rows that could not be read (newer-format ones are flagged separately). */
  skipped: number;
  newerFormat: boolean;
  /** The space holds no rows at all ("Deze koppeling bevat nog geen gegevens."). */
  empty: boolean;
  /** Pull cursor after the staging pull. */
  rev: number;
};

type Staged = { coll: CollName; doc: AnyDoc };
type Staging = { session: Session; keys: Keys; docs: Staged[]; skips: [string, Skip][]; preview: JoinPreview };
type Ref = { coll: CollName; id: string };

/** Thrown inside a cycle whose session went stale; swallowed by the loop. */
class Stale extends Error {
  constructor() {
    super("stale");
    this.name = "Stale";
  }
}

function parseKey(key: string): Ref | null {
  const i = key.indexOf("/");
  if (i <= 0) return null;
  const coll = key.slice(0, i);
  const id = key.slice(i + 1);
  return isColl(coll) && id ? { coll, id } : null;
}

const keyOf = (coll: CollName, id: string) => `${coll}/${id}` as OutboxKey;

function allKeys(db: Collections): OutboxKey[] {
  const out: OutboxKey[] = [];
  for (const coll of DOC_COLLS) for (const id of Object.keys(db[coll])) out.push(keyOf(coll, id));
  out.push("settings/settings", "timer/timer");
  return out;
}

function titleOf(coll: CollName, doc: AnyDoc | undefined): string {
  if (!doc) return "";
  const pick = (v: unknown) => (typeof v === "string" ? v : "");
  switch (coll) {
    case "tasks":
    case "moments":
      return pick(doc.title);
    case "lists":
    case "categories":
      return pick(doc.name);
    case "sessions":
      return pick(doc.label);
    case "dayPlans":
      return `Dagplan ${pick(doc.date)}`;
    case "settings":
      return "Instellingen";
    case "timer":
      return "Timer";
    default:
      return "";
  }
}

/** The form a local doc travels in: settings without the device-local fields. */
function toSynced(coll: CollName, doc: AnyDoc): AnyDoc {
  return coll === "settings" ? (stripDevice(doc as SettingsDoc) as AnyDoc) : doc;
}

/** A remote doc made safe to apply (forward-compatible settings). */
function fromRemote(coll: CollName, doc: AnyDoc): Staged {
  if (coll === "settings" && !doc.purged) return { coll, doc: { ...doc, ...normalizeSettings(doc as Partial<Settings>) } };
  return { coll, doc };
}

export function createSync(deps: SyncDeps) {
  const { store, outbox, persistOutbox, storage, transport, env = {} } = deps;
  const now = deps.now ?? Date.now;
  const reader = deps.reader ?? READER;
  const cryptoOk = deps.cryptoOk ?? cryptoAvailable;
  const openDoc = deps.open ?? ((s: Session, w: PulledDoc) => openWire(s, w, reader));
  const iso = () => new Date(now()).toISOString();

  const registries = new Registries(storage);

  let started = false;
  let stopped = false;
  let epoch = 0;
  let current: Session | null = null;
  let creds: Creds | null = null;
  let corrupt = false;
  let halted: SyncErrorKind | null = null;

  let loop: Promise<void> | null = null;
  let again = false;
  let wantFull = false;
  let cycleCtl: AbortController | null = null;
  let waiters: (() => void)[] = [];

  let held = 0;
  let adminTail: Promise<void> = Promise.resolve();
  let readyP: Promise<Session | null> = Promise.resolve(null);

  let staging: Staging | null = null;
  let stagingCtl: AbortController | null = null;

  let pushTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  const cleanups: (() => void)[] = [];

  // ---- status ------------------------------------------------------------------

  const publish = (patch: Partial<SyncInfo>) => store.setSync(patch);

  function publishRegistry() {
    const r = registries.summary();
    publish({ skipped: r.skipped, newerFormat: r.newerFormat, tooLarge: r.tooLarge, unsynced: r.unsynced });
  }

  function publishOff() {
    publish({ ...SYNC_OFF });
  }

  const alive = (s: Session) => s.epoch === epoch && !halted && !stopped;
  function check(s: Session) {
    if (!alive(s)) throw new Stale();
  }

  /** Stop for good in this window (another window changed the pairing). */
  function halt(kind: SyncErrorKind) {
    if (halted) return;
    halted = kind;
    epoch++;
    cycleCtl?.abort();
    stagingCtl?.abort();
    current = null;
    staging = null;
    if (pushTimer) clearTimeout(pushTimer);
    publish({ phase: "error", errorKind: kind, starting: false });
    flushWaiters();
  }

  function guard() {
    if (halted) throw new SyncError(halted);
    if (stopped) throw new SyncError("changed-elsewhere");
  }

  // ---- cycle scheduling ----------------------------------------------------------

  function flushWaiters() {
    const w = waiters;
    waiters = [];
    w.forEach((r) => r());
  }

  /** Ask for a cycle; resolves when a cycle that started after this call has finished. */
  function request(full = false): Promise<void> {
    if (full) wantFull = true;
    again = true;
    const p = new Promise<void>((res) => waiters.push(res));
    pump();
    return p;
  }

  function pump(): void {
    if (loop || held > 0) return;
    if (!again || !current || halted || stopped) {
      again = false;
      wantFull = false;
      flushWaiters();
      return;
    }
    loop = (async () => {
      while (again && current && held === 0 && !halted && !stopped) {
        again = false;
        const full = wantFull;
        wantFull = false;
        const batch = waiters;
        waiters = [];
        const s = current;
        const ctl = new AbortController();
        cycleCtl = ctl;
        try {
          await runCycle(s, ctl.signal, full);
        } finally {
          if (cycleCtl === ctl) cycleCtl = null;
          batch.forEach((r) => r());
        }
      }
    })().finally(() => {
      loop = null;
      pump();
    });
  }

  /**
   * Run `fn` with no cycle in flight: epoch++, abort, await the running cycle;
   * afterwards the current session is re-bound to the new epoch and cycles resume.
   */
  async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    held++;
    const prev = adminTail;
    let release!: () => void;
    adminTail = new Promise<void>((r) => (release = r));
    await prev;
    try {
      epoch++;
      cycleCtl?.abort();
      await loop?.catch(() => {});
      if (current) current = rebind(current, epoch);
      return await fn();
    } finally {
      if (current && !halted) current = rebind(current, epoch);
      held--;
      release();
      pump();
    }
  }

  // ---- the cycle -------------------------------------------------------------------

  async function runCycle(s: Session, signal: AbortSignal, full: boolean): Promise<void> {
    if (!alive(s)) return;
    publish({ phase: "syncing" });
    try {
      const pushed = await pushPhase(s, signal);
      await pullPhase(s, signal, full || pushed.needFull || (creds?.reader ?? 0) < reader);
      await repairPhase(s);
      check(s);
      publish({ phase: pushed.stop ? "error" : "idle", errorKind: pushed.stop, lastSyncAt: now() });
    } catch (e) {
      if (!alive(s) || e instanceof Stale || isAbortError(e)) return;
      const err = toSyncError(e);
      publish({ phase: err.kind === "offline" || err.kind === "timeout" ? "offline" : "error", errorKind: err.kind });
    }
  }

  /** Re-stamp a doc whose updatedAt is not canonical (old imports) so it can be sealed. */
  function canonicalDoc(ref: Ref): AnyDoc | undefined {
    const doc = getDoc(store.getState().db, ref.coll, ref.id);
    if (!doc || TS_RE.test(doc.updatedAt)) return doc;
    store.transact((tx) => {
      const d = tx.get(ref.coll, ref.id);
      if (d) tx.put(ref.coll, { ...d, updatedAt: "" });
    });
    return getDoc(store.getState().db, ref.coll, ref.id);
  }

  async function pushPhase(s: Session, signal: AbortSignal): Promise<{ needFull: boolean; stop: "clock" | "quota" | null }> {
    let needFull = false;
    let stop: "clock" | "quota" | null = null;
    const queue = [...outbox];
    let i = 0;
    while (i < queue.length && !stop) {
      const batch: { key: OutboxKey; ref: Ref; wire: WireDoc }[] = [];
      let bytes = 2;
      while (i < queue.length && batch.length < PUSH_MAX_ITEMS) {
        const key = queue[i];
        const ref = parseKey(key);
        if (!ref) {
          outbox.delete(key);
          i++;
          continue;
        }
        if (!outbox.has(key)) {
          i++;
          continue;
        }
        const doc = canonicalDoc(ref);
        if (!doc) {
          outbox.delete(key); // vanished locally: nothing to send
          i++;
          continue;
        }
        const wire = await seal(s, ref.coll, toSynced(ref.coll, doc));
        check(s);
        if (wire.blob.length > MAX_BLOB) {
          registries.setTooLarge(key, { coll: ref.coll, id: ref.id, title: titleOf(ref.coll, doc) });
          i++;
          continue;
        }
        registries.clearTooLarge(key);
        const size = JSON.stringify(wire).length + 1;
        if (batch.length && bytes + size > PUSH_MAX_BYTES) break; // goes into the next batch
        batch.push({ key, ref, wire });
        bytes += size;
        i++;
      }
      if (!batch.length) continue;
      const res = await transport.push(s.space, s.auth, batch.map((b) => b.wire), signal);
      check(s);
      if (res.results.length !== batch.length) throw new SyncError("server", { code: "PUSH_RESULTS" });
      const db = store.getState().db;
      res.results.forEach((r: PushResult, j) => {
        const b = batch[j];
        switch (r) {
          case "ok": {
            const cur = getDoc(db, b.ref.coll, b.ref.id);
            if (!cur || cur.updatedAt === b.wire.updated_at) outbox.delete(b.key);
            registries.clearUnsynced(b.key);
            break;
          }
          case "stale":
            outbox.delete(b.key);
            needFull = true;
            break;
          case "invalid":
            outbox.delete(b.key);
            registries.setUnsynced(b.key, { coll: b.ref.coll, id: b.ref.id, title: titleOf(b.ref.coll, getDoc(db, b.ref.coll, b.ref.id)) });
            break;
          case "clock":
          case "quota":
            stop ??= r; // keep it queued, stop pushing this cycle
            break;
        }
      });
      persistOutbox();
      registries.save();
      publishRegistry();
    }
    registries.save();
    publishRegistry();
    return { needFull, stop };
  }

  /** Save the cursor (and optionally reader) compare-and-set; a lost CAS halts this window. */
  function saveCursor(patch: Partial<Pick<Creds, "cursor" | "reader">>) {
    if (!creds) throw new Stale();
    const next: Creds = { ...creds, ...patch };
    if (!saveCreds(storage, next, credsId(creds))) {
      halt("changed-elsewhere");
      throw new Stale();
    }
    creds = next;
  }

  async function pullPhase(s: Session, signal: AbortSignal | undefined, full: boolean): Promise<void> {
    if (!creds) throw new Stale();
    let since = full ? 0 : creds.cursor;
    if (full) registries.clearSkips();
    for (;;) {
      const res = await transport.pull(s.space, s.auth, since, PULL_PAGE, signal);
      check(s);
      if (res.more && res.rev <= since) throw new SyncError("server", { code: "PULL_NO_PROGRESS" });
      const opened = await Promise.all(res.docs.map(async (w) => [w, await openDoc(s, w)] as const));
      check(s);
      const apply: Staged[] = [];
      for (const [w, o] of opened) {
        if (o.ok) {
          registries.unskip(w.k);
          if (!outbox.has(keyOf(o.coll, o.doc.id))) apply.push(fromRemote(o.coll, o.doc));
        } else registries.skip(w.k, { rev: w.rev, why: o.why, at: w.updated_at });
      }
      store.applyRemote(apply);
      since = Math.max(since, res.rev);
      saveCursor({ cursor: since });
      registries.save();
      publishRegistry();
      if (!res.more) break;
    }
    if (full) saveCursor({ reader });
  }

  /** P2 (§5.9): re-stamp local docs whose server row is unreadable so the next push overwrites it. */
  async function repairPhase(s: Session): Promise<void> {
    const todo = registries.repairable();
    if (!todo.length) return;
    const db = store.getState().db;
    const map = new Map<string, Ref>();
    for (const key of allKeys(db)) {
      const ref = parseKey(key)!;
      map.set(await opaqueKey(s, ref.coll, ref.id), ref);
    }
    check(s);
    const fixes: (Ref & { after: string })[] = [];
    for (const [k, sk] of todo) {
      registries.markTried(k);
      const ref = map.get(k);
      if (ref) fixes.push({ ...ref, after: sk.at });
    }
    registries.save();
    if (!fixes.length) return;
    store.transact((tx) => {
      for (const f of fixes) {
        const d = tx.get(f.coll, f.id);
        if (d) tx.put(f.coll, d, { after: TS_RE.test(f.after) ? f.after : undefined });
      }
    });
    for (const f of fixes) outbox.add(keyOf(f.coll, f.id));
    persistOutbox();
    again = true; // push the repaired docs right after this cycle
  }

  // ---- lifecycle ---------------------------------------------------------------------

  function attachEnv() {
    const { window: win, document: doc } = env;
    const wake = () => {
      if (!doc || doc.visibilityState === "visible") void request();
    };
    if (doc) {
      doc.addEventListener("visibilitychange", wake);
      cleanups.push(() => doc.removeEventListener("visibilitychange", wake));
      pollTimer = setInterval(wake, deps.pollMs ?? POLL_MS);
    }
    if (win) {
      const go = () => void request();
      win.addEventListener("focus", wake);
      win.addEventListener("online", go);
      cleanups.push(() => {
        win.removeEventListener("focus", wake);
        win.removeEventListener("online", go);
      });
      cleanups.push(
        watchCreds(win, (next) => {
          if (halted || stopped) return;
          const mine: CredsId | null | "corrupt" = corrupt ? "corrupt" : credsId(creds);
          if (!sameId(next, mine)) halt("changed-elsewhere");
        }),
      );
    }
  }

  function start(): void {
    if (started) return;
    started = true;
    attachEnv();
    const c = loadCreds(storage);
    if (c === "corrupt") {
      corrupt = true;
      publish({ ...SYNC_OFF, phase: "error", errorKind: "corrupt-creds" });
      return;
    }
    if (!c) {
      publishOff();
      return;
    }
    creds = c;
    registries.load(c.space);
    // Synchronously "starting": the UI treats this as paired; key derivation never blocks hydration.
    publish({ ...SYNC_OFF, phase: "syncing", paired: true, starting: true, spaceId: c.space });
    publishRegistry();
    if (!cryptoOk()) {
      publish({ phase: "error", errorKind: "unsupported", starting: false });
      return;
    }
    readyP = exclusive(async () => {
      const keys = await keysFor(c.master);
      if (halted || stopped || creds !== c) return null;
      current = makeSession(c.space, c.master, keys, epoch);
      publish({ starting: false });
      return current;
    }).catch((e: unknown) => {
      publish({ phase: "error", errorKind: toSyncError(e).kind, starting: false });
      return null;
    });
    void request(c.reader < reader);
  }

  function stop(): void {
    stopped = true;
    epoch++;
    cycleCtl?.abort();
    stagingCtl?.abort();
    if (pushTimer) clearTimeout(pushTimer);
    if (pollTimer) clearInterval(pollTimer);
    cleanups.splice(0).forEach((f) => f());
    flushWaiters();
  }

  function schedulePush(delay = deps.pushDelayMs ?? PUSH_DELAY_MS): void {
    if (!creds || halted || stopped) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushTimer = null;
      void request();
    }, delay);
  }

  /** Run a cycle now and reject with its error (createSpace awaits its push this way). */
  async function flush(): Promise<void> {
    await request();
    const st = store.getState().sync;
    if (halted) throw new SyncError(halted);
    if (!current) throw new SyncError("auth");
    if ((st.phase === "error" || st.phase === "offline") && st.errorKind) throw new SyncError(st.errorKind);
  }

  // ---- pairing operations ------------------------------------------------------------

  function forgetLocal(): void {
    const id = credsId(creds);
    if (id) {
      const stored = loadCreds(storage);
      if (stored === "corrupt" || (stored && !sameId(credsId(stored), id))) {
        halt("changed-elsewhere");
        throw new SyncError("changed-elsewhere");
      }
      if (stored) saveCreds(storage, null, id);
      forgetKeys(id.master);
    }
    creds = null;
    current = null;
    corrupt = false;
    registries.clear();
    outbox.clear();
    persistOutbox();
    publishOff();
  }

  function markAllDirty(): void {
    outbox.clear();
    for (const k of allKeys(store.getState().db)) outbox.add(k);
    persistOutbox();
  }

  /** First device: a new space with a fresh M; the push is AWAITED before a code may be shown (§5.6). */
  async function createSpace(): Promise<Session> {
    const s = await exclusive(async () => {
      guard();
      if (corrupt) throw new SyncError("corrupt-creds");
      if (creds) throw new SyncError("already-paired");
      if (!cryptoOk()) throw new SyncError("unsupported");
      const master = newMaster();
      const keys = await keysFor(master);
      const { space } = await transport.createSpace(keys.auth);
      guard();
      const next: Creds = { v: 2, space, master, cursor: 0, pairedAt: iso(), reader };
      if (!saveCreds(storage, next, null)) {
        halt("changed-elsewhere");
        throw new SyncError("changed-elsewhere");
      }
      creds = next;
      registries.reset(space);
      registries.save();
      markAllDirty();
      current = makeSession(space, master, keys, epoch);
      publish({ ...SYNC_OFF, phase: "syncing", paired: true, spaceId: space });
      publishRegistry();
      return current;
    });
    await flush();
    return current ?? s;
  }

  function cancelJoin(): void {
    stagingCtl?.abort();
    stagingCtl = null;
    staging = null;
  }

  /**
   * Phase 1 of joining (§5.7): validate, check the auth, full pull into an
   * in-memory staging area and return a preview. Nothing is stored yet.
   */
  async function prepareJoin(space: string, master: string, signal?: AbortSignal): Promise<JoinPreview> {
    guard();
    if (corrupt) throw new SyncError("corrupt-creds");
    if (creds) throw new SyncError("already-paired", { detail: creds.space === space ? "same-space" : null });
    if (!cryptoOk()) throw new SyncError("unsupported");
    const sp = canonicalSpace(space);
    if (!sp || !isMaster(master)) throw new SyncError("pair-failed");
    cancelJoin();
    const ctl = new AbortController();
    stagingCtl = ctl;
    if (signal) {
      if (signal.aborted) ctl.abort();
      else signal.addEventListener("abort", () => ctl.abort(), { once: true });
    }
    const live = () => {
      if (ctl.signal.aborted || stagingCtl !== ctl) throw abortError();
    };
    try {
      const keys = await keysFor(master);
      live();
      const session = makeSession(sp, master, keys, -1);
      await transport.check(sp, keys.auth, ctl.signal);
      live();
      const byKey = new Map<OutboxKey, Staged>();
      const skips: [string, Skip][] = [];
      let since = 0;
      let rows = 0;
      for (;;) {
        const res = await transport.pull(sp, keys.auth, since, PULL_PAGE, ctl.signal);
        live();
        if (res.more && res.rev <= since) throw new SyncError("server", { code: "PULL_NO_PROGRESS" });
        rows += res.docs.length;
        const opened = await Promise.all(res.docs.map(async (w) => [w, await openDoc(session, w)] as const));
        live();
        for (const [w, o] of opened) {
          if (o.ok) {
            const key = keyOf(o.coll, o.doc.id);
            const prev = byKey.get(key);
            if (!prev || prev.doc.updatedAt <= o.doc.updatedAt) byKey.set(key, fromRemote(o.coll, o.doc));
          } else skips.push([w.k, { rev: w.rev, why: o.why, at: w.updated_at }]);
        }
        since = Math.max(since, res.rev);
        if (!res.more) break;
      }
      const docs = [...byKey.values()];
      const liveDocs = (coll: CollName) => docs.filter((d) => d.coll === coll && !d.doc.deletedAt && !d.doc.purged);
      const lists = liveDocs("lists")
        .map((d) => d.doc)
        .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
      const preview: JoinPreview = {
        space: sp,
        counts: { tasks: liveDocs("tasks").length, moments: liveDocs("moments").length, lists: lists.length },
        listNames: lists.slice(0, 5).map((l) => (typeof l.name === "string" ? l.name : "")),
        latest: docs.reduce<string | null>((m, d) => (m === null || d.doc.updatedAt > m ? d.doc.updatedAt : m), null),
        skipped: skips.filter(([, s]) => s.why !== "newer-format").length,
        newerFormat: skips.some(([, s]) => s.why === "newer-format"),
        empty: rows === 0,
        rev: since,
      };
      staging = { session, keys, docs, skips, preview };
      return preview;
    } catch (e) {
      if (stagingCtl === ctl) stagingCtl = null;
      if (ctl.signal.aborted || isAbortError(e)) throw abortError();
      throw toSyncError(e);
    }
  }

  /** Phase 2 of joining: merge the staged docs, store the creds, mark only newer/unknown local docs dirty. */
  async function commitJoin(): Promise<void> {
    const st = staging;
    if (!st) throw new SyncError("pair-failed");
    await exclusive(async () => {
      guard();
      if (staging !== st) throw new SyncError("pair-failed");
      if (creds) throw new SyncError("already-paired", { detail: creds.space === st.session.space ? "same-space" : null });
      if (loadCreds(storage) !== null) {
        halt("changed-elsewhere");
        throw new SyncError("changed-elsewhere");
      }
      store.applyRemote(st.docs);
      const next: Creds = { v: 2, space: st.session.space, master: st.session.master, cursor: st.preview.rev, pairedAt: iso(), reader };
      if (!saveCreds(storage, next, null)) {
        halt("changed-elsewhere");
        throw new SyncError("changed-elsewhere");
      }
      creds = next;
      staging = null;
      stagingCtl = null;
      registries.reset(next.space);
      for (const [k, sk] of st.skips) registries.skip(k, sk);
      registries.save();
      // Dirty = local docs the space does not have, or has an older version of (tombstones included).
      const stagedAt = new Map<string, string>(st.docs.map((d) => [keyOf(d.coll, d.doc.id), d.doc.updatedAt]));
      const db = store.getState().db;
      outbox.clear();
      for (const key of allKeys(db)) {
        const ref = parseKey(key)!;
        const at = stagedAt.get(key);
        const d = getDoc(db, ref.coll, ref.id);
        if (d && (at === undefined || d.updatedAt > at)) outbox.add(key);
      }
      persistOutbox();
      current = makeSession(next.space, next.master, st.keys, epoch);
      publish({ ...SYNC_OFF, phase: "syncing", paired: true, spaceId: next.space });
      publishRegistry();
    });
    void request();
  }

  /** Stop syncing on this device; `wipe` deletes the server copy first (must succeed). Local data stays. */
  async function leave(wipe: boolean): Promise<void> {
    await exclusive(async () => {
      guard();
      cancelJoin();
      if (corrupt) {
        clearCorruptCreds(storage);
        corrupt = false;
        registries.clear();
        publishOff();
        return;
      }
      if (!creds) {
        publishOff();
        return;
      }
      if (wipe) {
        if (!cryptoOk()) throw new SyncError("unsupported");
        const keys = await keysFor(creds.master);
        guard();
        await transport.deleteSpace(creds.space, keys.auth);
        guard();
      }
      forgetLocal();
    });
  }

  /** "Koppeling herstellen" (corrupt creds) and "Opnieuw koppelen" (auth): forget the creds, keep the data. */
  function forget(): Promise<void> {
    return leave(false);
  }

  /**
   * "Apparaat kwijt? Maak een nieuwe sleutel" (§5.8): pull with the old
   * session, push everything into a NEW space under a fresh M, delete the old
   * space, then switch. Any failure deletes the new space and keeps the old creds.
   */
  async function rotate(): Promise<Session> {
    const s = await exclusive(async () => {
      guard();
      if (!creds) throw new SyncError("auth");
      if (!cryptoOk() || !current) throw new SyncError("unsupported");
      if (env.online && !env.online()) throw new SyncError("offline");
      const old = current;
      const oldId = credsId(creds)!;
      try {
        await pullPhase(old, undefined, false);
      } catch (e) {
        throw e instanceof Stale ? new SyncError(halted ?? "changed-elsewhere") : toSyncError(e);
      }
      const master = newMaster();
      const keys = await keysFor(master);
      const { space } = await transport.createSpace(keys.auth);
      const fresh = makeSession(space, master, keys, epoch);
      let rev = 0;
      const pushed = new Map<OutboxKey, string>();
      try {
        let batch: { key: OutboxKey; wire: WireDoc }[] = [];
        let bytes = 2;
        const send = async () => {
          if (!batch.length) return;
          const res = await transport.push(space, keys.auth, batch.map((b) => b.wire));
          check(fresh);
          res.results.forEach((r, i) => {
            if (r !== "ok") throw new SyncError(r === "clock" || r === "quota" ? r : "server", { code: `PUSH_${r}` });
            pushed.set(batch[i].key, batch[i].wire.updated_at);
          });
          rev = res.rev;
          batch = [];
          bytes = 2;
        };
        for (const key of allKeys(store.getState().db)) {
          const ref = parseKey(key)!;
          const doc = canonicalDoc(ref);
          if (!doc) continue;
          const wire = await seal(fresh, ref.coll, toSynced(ref.coll, doc));
          check(fresh);
          if (wire.blob.length > MAX_BLOB) {
            registries.setTooLarge(key, { coll: ref.coll, id: ref.id, title: titleOf(ref.coll, doc) });
            continue;
          }
          const size = JSON.stringify(wire).length + 1;
          if (batch.length >= PUSH_MAX_ITEMS || bytes + size > PUSH_MAX_BYTES) await send();
          batch.push({ key, wire });
          bytes += size;
        }
        await send();
        await transport.deleteSpace(old.space, old.auth);
        check(fresh);
      } catch (e) {
        await transport.deleteSpace(space, keys.auth).catch(() => {});
        if (e instanceof Stale) throw new SyncError(halted ?? "changed-elsewhere");
        throw toSyncError(e);
      }
      const next: Creds = { v: 2, space, master, cursor: rev, pairedAt: iso(), reader };
      if (!saveCreds(storage, next, oldId)) {
        halt("changed-elsewhere");
        throw new SyncError("changed-elsewhere");
      }
      creds = next;
      current = fresh;
      forgetKeys(oldId.master);
      registries.reset(space, { tooLarge: true });
      registries.save();
      const db = store.getState().db;
      for (const [key, at] of pushed) {
        const ref = parseKey(key)!;
        const d = getDoc(db, ref.coll, ref.id);
        if (!d || d.updatedAt === at) outbox.delete(key);
      }
      persistOutbox();
      publish({ phase: "idle", spaceId: space, errorKind: null, lastSyncAt: now() });
      publishRegistry();
      return fresh;
    });
    void request();
    return s;
  }

  return {
    start,
    stop,
    schedulePush,
    /** "Nu synchroniseren": run a cycle; never rejects (the outcome is in the store's sync status). */
    syncNow: (): Promise<void> => request(),
    /** Run a cycle and reject with a SyncError when it failed. */
    flush,
    /** Resolves with the session once the keys are derived (null when not paired). Pairing buttons await this. */
    ready: (): Promise<Session | null> => readyP,
    /** The store's sync status. */
    status: (): SyncInfo => store.getState().sync,
    /** The current session (null while unpaired, starting or stopped). */
    session: (): Session | null => current,
    /** The space id this device is paired with (also while starting). */
    pairedSpace: (): string | null => creds?.space ?? null,
    createSpace,
    prepareJoin,
    commitJoin,
    cancelJoin,
    leave,
    forget,
    rotate,
    /** Tests: resolves when no cycle and no exclusive operation is running or queued. */
    async idle(): Promise<void> {
      for (let i = 0; i < 1000 && (loop || held > 0 || again); i++) {
        await adminTail;
        await (loop ?? Promise.resolve());
        await new Promise((r) => setTimeout(r, 0));
      }
    },
  };
}

export type SyncEngine = ReturnType<typeof createSync>;
export type { ItemRef };
