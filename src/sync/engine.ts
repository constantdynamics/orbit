// E2E sync engine (PROTOCOL §5).
//
// The engine works on an immutable Session {epoch, space, master, auth, enc,
// name}. Every cycle captures ONE session and, after every await, checks that
// its epoch is still current; a stale cycle drops all its results (no store,
// creds, cursor or registry writes, no next RPC). createSpace/join/leave/
// rotate run as exclusive operations: epoch++, abort the running cycle, await
// it, swap creds and keys together, then start a NEW cycle. Callers waiting on
// an invalidated cycle are served by the next one (a pending full pull is kept
// in a flag, never folded into the old promise).
//
// Cycle: push the outbox (per-item results) → pull pages since the cursor
// (each doc opened on its own; unreadable rows go to the skips registry and
// never block the cursor; docs of collections this build does not know are
// ignored) → full pull instead when a push came back `stale`, or this build
// reads a newer format or knows more collections than at the last full pull
// → P2 skip repair.
//
// Creds are written compare-and-set and other windows are watched through
// `storage` events: any change of (space, master) by another window stops
// this engine with "changed-elsewhere" (it never writes creds again).
//
// Every public operation rejects only with a SyncError (prepareJoin also with
// a DOMException "AbortError" when it is cancelled).
import { DOC_COLLS, normalizeSettings, SEED_TIME } from "@/domain/seed";
import type { CollName, Collections, Settings, SettingsDoc } from "@/domain/types";
import { stripDevice } from "@/store/device";
import { type AnyDoc, getDoc, type OutboxKey, type Store, SYNC_OFF, type SyncInfo } from "@/store/store";
import { isCanonicalTs, isColl, KNOWN, MAX_BLOB, open as openWire, opaqueKey, type Opened, type PulledDoc, seal, type WireDoc } from "./codec";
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
  /** The outbox (keys of local docs waiting to be pushed); shared with the store's commit hook. */
  outbox: Set<OutboxKey>;
  persistOutbox: () => void;
  /** localStorage (or a MemoryStorage in tests): creds and the local registries. */
  storage: KV;
  transport: Transport;
  env?: SyncEnv;
  now?: () => number;
  /** Highest blob format this build reads (tests simulate a READER bump). */
  reader?: number;
  /** Version of the collection set this build knows (tests simulate a KNOWN bump). */
  known?: number;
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
  /** Latest updated_at among the readable docs (null when there are none). */
  latest: string | null;
  /** Rows that could not be read (newer-format ones are flagged separately). */
  skipped: number;
  newerFormat: boolean;
  /** Nothing but untouched defaults (or no rows at all): "Deze koppeling bevat nog geen gegevens." */
  empty: boolean;
  /** Pull cursor after the staging pull. */
  rev: number;
};

/** How a cycle ended (`request()` resolves with it; null = no cycle could run). */
export type CycleOutcome = { ok: true } | { ok: false; error: SyncError };

type Staged = { coll: CollName; doc: AnyDoc };
type Staging = { session: Session; keys: Keys; docs: Staged[]; skips: [string, Skip][]; preview: JoinPreview };
type Ref = { coll: CollName; id: string };
type Waiter = (o: CycleOutcome | null) => void;
type PushItem = { key: OutboxKey; ref: Ref; wire: WireDoc; size: number };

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
    case "notes":
      return pick(doc.text).split("\n")[0].slice(0, 60);
    case "goals":
    case "rewards":
    case "purchases":
      return pick(doc.title);
    case "weeks":
      return `Week ${pick(doc.week)}`;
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

/** Content-free tombstone (§5.9): what a deletion looks like without its content. */
function purgedForm(d: AnyDoc): AnyDoc {
  return { id: d.id, createdAt: d.createdAt, updatedAt: d.updatedAt, deletedAt: d.deletedAt ?? d.updatedAt, purged: true };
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
  const known = deps.known ?? KNOWN;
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

  // Cycle scheduling.
  let loop: Promise<void> | null = null;
  let again = false;
  let wantFull = false;
  let cycleCtl: AbortController | null = null;
  let waiters: Waiter[] = [];

  // Exclusive operations (start's key derivation, createSpace, commitJoin, leave, rotate).
  let held = 0;
  let adminTail: Promise<void> = Promise.resolve();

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

  const alive = (s: Session) => s.epoch === epoch && !halted && !stopped;
  function check(s: Session) {
    if (!alive(s)) throw new Stale();
  }

  function settle(list: Waiter[], o: CycleOutcome | null) {
    for (const w of list) w(o);
  }

  function flushWaiters() {
    settle(waiters.splice(0), null);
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
    if (pollTimer) clearInterval(pollTimer);
    pushTimer = pollTimer = null;
    publish({ phase: "error", errorKind: kind, starting: false });
    flushWaiters();
  }

  function guard() {
    if (halted) throw new SyncError(halted);
    if (stopped) throw new SyncError("changed-elsewhere");
  }

  /** Why no cycle could run for a caller that needed one. */
  function noCycleError(): SyncError {
    if (halted) return new SyncError(halted);
    if (stopped) return new SyncError("changed-elsewhere");
    if (corrupt) return new SyncError("corrupt-creds");
    if (creds) return new SyncError(store.getState().sync.errorKind ?? "crypto");
    return new SyncError("pair-failed");
  }

  // ---- cycle scheduling ----------------------------------------------------------

  /** Ask for a cycle; resolves with the outcome of a cycle that started after this call (null: none can run). */
  function request(full = false): Promise<CycleOutcome | null> {
    if (full) wantFull = true;
    again = true;
    const p = new Promise<CycleOutcome | null>((res) => waiters.push(res));
    pump();
    return p;
  }

  function pump(): void {
    if (loop || held > 0) return;
    if (!current || halted || stopped) {
      again = false;
      wantFull = false;
      flushWaiters();
      return;
    }
    if (!again) return;
    loop = (async () => {
      while (again && current && held === 0 && !halted && !stopped) {
        again = false;
        const full = wantFull;
        wantFull = false;
        const batch = waiters.splice(0);
        const s = current;
        const ctl = new AbortController();
        cycleCtl = ctl;
        let o: CycleOutcome | "stale";
        try {
          o = await runCycle(s, ctl.signal, full);
        } finally {
          if (cycleCtl === ctl) cycleCtl = null;
        }
        if (o !== "stale") {
          settle(batch, o);
        } else if (held > 0 || halted || stopped) {
          // Invalidated by an exclusive operation (or a halt): the next cycle serves these callers.
          waiters.unshift(...batch);
          wantFull ||= full;
          again = true;
        } else {
          settle(batch, null); // defensive: never spin on a cycle that cannot run
        }
      }
    })().finally(() => {
      loop = null;
      pump();
    });
  }

  /**
   * Run `fn` with no cycle in flight: epoch++, abort, await the running cycle;
   * the current session is re-bound to the new epoch (so `fn` may use it) and
   * cycles resume afterwards. Exclusive operations run one after another.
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

  async function runCycle(s: Session, signal: AbortSignal, full: boolean): Promise<CycleOutcome | "stale"> {
    if (!alive(s)) return "stale";
    publish({ phase: "syncing" });
    try {
      const pushed = await pushPhase(s, signal);
      await pullPhase(s, signal, full || pushed.needFull || (creds?.reader ?? 0) < reader || (creds?.known ?? 0) < known);
      await repairPhase(s);
      check(s);
      const error = pushed.stop ? new SyncError(pushed.stop) : null;
      publish({ phase: error ? "error" : "idle", errorKind: error?.kind ?? null, lastSyncAt: now() });
      return error ? { ok: false, error } : { ok: true };
    } catch (e) {
      if (!alive(s) || e instanceof Stale) return "stale";
      const error = toSyncError(e);
      publish({ phase: error.kind === "offline" || error.kind === "timeout" ? "offline" : "error", errorKind: error.kind });
      return { ok: false, error };
    }
  }

  /** The local doc, re-stamped first when its updatedAt is not a canonical ISO string (old imports). */
  function canonicalDoc(ref: Ref): AnyDoc | undefined {
    const doc = getDoc(store.getState().db, ref.coll, ref.id);
    if (!doc || isCanonicalTs(doc.updatedAt)) return doc;
    store.transact((tx) => {
      const d = tx.get(ref.coll, ref.id);
      if (d) tx.put(ref.coll, { ...d, updatedAt: "" });
    });
    return getDoc(store.getState().db, ref.coll, ref.id);
  }

  /** Seal one outbox entry, or settle it locally (vanished, broken, too large). */
  async function preparePush(s: Session, key: OutboxKey): Promise<PushItem | null> {
    const ref = parseKey(key);
    if (!ref) {
      outbox.delete(key);
      return null;
    }
    if (!outbox.has(key)) return null;
    const doc = canonicalDoc(ref);
    if (!doc) {
      outbox.delete(key); // vanished locally: nothing to send
      registries.clearTooLarge(key);
      return null;
    }
    if (doc.id !== ref.id) {
      // Broken local data (the doc's id differs from its key): another device could never apply it.
      outbox.delete(key);
      registries.setUnsynced(key, { coll: ref.coll, id: ref.id, title: titleOf(ref.coll, doc) });
      return null;
    }
    const synced = toSynced(ref.coll, doc);
    let wire = await seal(s, ref.coll, synced);
    check(s);
    if (wire.blob.length > MAX_BLOB && synced.deletedAt && !synced.purged) {
      // A deletion must still reach the other devices: send it content-free.
      wire = await seal(s, ref.coll, purgedForm(synced));
      check(s);
    }
    if (wire.blob.length > MAX_BLOB) {
      registries.setTooLarge(key, { coll: ref.coll, id: ref.id, title: titleOf(ref.coll, doc) });
      return null; // stays in the outbox, out of the batch
    }
    registries.clearTooLarge(key);
    return { key, ref, wire, size: JSON.stringify(wire).length + 1 };
  }

  async function pushPhase(s: Session, signal: AbortSignal): Promise<{ needFull: boolean; stop: "clock" | "quota" | null }> {
    let needFull = false;
    let stop: "clock" | "quota" | null = null;
    const queue = [...outbox];
    let i = 0;
    let carry: PushItem | null = null;
    while (!stop && (carry || i < queue.length)) {
      const batch: PushItem[] = [];
      let bytes = 2; // "[" + "]"
      if (carry) {
        batch.push(carry);
        bytes += carry.size;
        carry = null;
      }
      while (i < queue.length && batch.length < PUSH_MAX_ITEMS) {
        const item = await preparePush(s, queue[i++]);
        if (!item) continue;
        if (batch.length && bytes + item.size > PUSH_MAX_BYTES) {
          carry = item; // first item of the next batch (already sealed)
          break;
        }
        batch.push(item);
        bytes += item.size;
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

  /** Save the cursor (and optionally reader/known) compare-and-set; a lost CAS halts this window. */
  function saveCursor(patch: Partial<Pick<Creds, "cursor" | "reader" | "known">>) {
    if (!creds) throw new Stale();
    const next: Creds = { ...creds, ...patch };
    if (!saveCreds(storage, next, credsId(creds))) {
      halt("changed-elsewhere");
      throw new Stale();
    }
    creds = next;
  }

  async function openPage(s: Session, docs: PulledDoc[]): Promise<[PulledDoc, Opened][]> {
    // open() never throws, so one bad row never rejects the page.
    return Promise.all(docs.map(async (w) => [w, await openDoc(s, w)] as [PulledDoc, Opened]));
  }

  async function pullPhase(s: Session, signal: AbortSignal | undefined, full: boolean): Promise<void> {
    if (!creds) throw new Stale();
    let since = full ? 0 : creds.cursor;
    if (full) registries.clearSkips(); // rebuilt from this pull
    for (;;) {
      const res = await transport.pull(s.space, s.auth, since, PULL_PAGE, signal);
      check(s);
      if (res.more && res.rev <= since) throw new SyncError("server", { code: "PULL_NO_PROGRESS" });
      const opened = await openPage(s, res.docs);
      check(s);
      const apply: Staged[] = [];
      for (const [w, o] of opened) {
        if (o.ok) {
          registries.unskip(w.k);
          // Never overwrite a local edit that is still waiting to be pushed.
          if (!outbox.has(keyOf(o.coll, o.doc.id))) apply.push(fromRemote(o.coll, o.doc));
        } else if (o.why === "unknown-coll") registries.unskip(w.k); // a newer Orbit's or Tep's collection: not ours
        else registries.skip(w.k, { rev: w.rev, why: o.why, at: w.updated_at });
      }
      store.applyRemote(apply);
      since = Math.max(since, res.rev);
      saveCursor({ cursor: since });
      registries.save();
      publishRegistry();
      if (!res.more) break;
    }
    if (full) saveCursor({ reader, known });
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
        if (d) tx.put(f.coll, d, { after: isCanonicalTs(f.after) ? f.after : undefined });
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
          if (!sameId(next, mine)) halt("changed-elsewhere"); // cursor-only changes keep the identity
        }),
      );
    }
  }

  function start(): void {
    if (started) return;
    started = true;
    attachEnv();
    const c = loadCreds(storage); // a legacy record (2.0.0 test build) is dropped silently
    if (c === "corrupt") {
      corrupt = true;
      publish({ ...SYNC_OFF, phase: "error", errorKind: "corrupt-creds" });
      return;
    }
    if (!c) {
      publish({ ...SYNC_OFF });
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
    void exclusive(async () => {
      try {
        const keys = await keysFor(c.master);
        if (halted || stopped || creds !== c) return;
        current = makeSession(c.space, c.master, keys, epoch);
        publish({ starting: false });
      } catch (e) {
        publish({ phase: "error", errorKind: toSyncError(e).kind, starting: false });
      }
    });
    void request(c.reader < reader || c.known < known);
  }

  function stop(): void {
    stopped = true;
    epoch++;
    cycleCtl?.abort();
    stagingCtl?.abort();
    if (pushTimer) clearTimeout(pushTimer);
    if (pollTimer) clearInterval(pollTimer);
    pushTimer = pollTimer = null;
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

  /** Resolves once every queued exclusive operation is done, with the session (null when not paired). */
  async function ready(): Promise<Session | null> {
    for (let t = adminTail; ; t = adminTail) {
      await t;
      if (t === adminTail) return current;
    }
  }

  /** Run a cycle now; rejects with the cycle's SyncError (or why no cycle could run). */
  async function flush(): Promise<void> {
    const o = await request();
    if (o === null) throw noCycleError();
    if (!o.ok) throw o.error;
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
    publish({ ...SYNC_OFF });
  }

  function markAllDirty(): void {
    outbox.clear();
    for (const k of allKeys(store.getState().db)) outbox.add(k);
    persistOutbox();
  }

  const asSyncError = (e: unknown): SyncError => toSyncError(e);

  /**
   * First device (§5.6): a new space under a fresh M, every local doc marked
   * dirty, and the first push AWAITED before a code may be shown. When the
   * space was created but the push failed, the device stays paired (status
   * shows the error) and this rejects with the push's SyncError.
   */
  async function createSpace(): Promise<Session> {
    let s: Session;
    try {
      s = await exclusive(async () => {
        guard();
        if (corrupt) throw new SyncError("corrupt-creds");
        if (creds) throw new SyncError("already-paired");
        if (!cryptoOk()) throw new SyncError("unsupported");
        cancelJoin();
        const master = newMaster();
        const keys = await keysFor(master);
        const { space } = await transport.createSpace(keys.auth);
        guard();
        const next: Creds = { v: 2, space, master, cursor: 0, pairedAt: iso(), reader, known };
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
    } catch (e) {
      throw asSyncError(e);
    }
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
      try {
        await transport.check(sp, keys.auth, ctl.signal);
      } catch (e) {
        // The space behind a freshly delivered box must exist: a 28000 here means the pairing went wrong.
        if (e instanceof SyncError && e.kind === "auth") throw new SyncError("pair-failed", { cause: e, code: e.code });
        throw e;
      }
      live();
      const byKey = new Map<OutboxKey, Staged>();
      const skips: [string, Skip][] = [];
      let since = 0;
      for (;;) {
        const res = await transport.pull(sp, keys.auth, since, PULL_PAGE, ctl.signal);
        live();
        if (res.more && res.rev <= since) throw new SyncError("server", { code: "PULL_NO_PROGRESS" });
        const opened = await openPage(session, res.docs);
        live();
        for (const [w, o] of opened) {
          if (o.ok) {
            const key = keyOf(o.coll, o.doc.id);
            const prev = byKey.get(key);
            if (!prev || prev.doc.updatedAt <= o.doc.updatedAt) byKey.set(key, fromRemote(o.coll, o.doc));
          } else if (o.why !== "unknown-coll") skips.push([w.k, { rev: w.rev, why: o.why, at: w.updated_at }]);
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
        empty: skips.length === 0 && docs.every((d) => d.doc.updatedAt <= SEED_TIME),
        rev: since,
      };
      staging = { session, keys, docs, skips, preview };
      return preview;
    } catch (e) {
      if (stagingCtl === ctl) stagingCtl = null;
      if (ctl.signal.aborted || isAbortError(e)) throw abortError();
      throw asSyncError(e);
    }
  }

  /** Phase 2 of joining: merge the staged docs, store the creds, mark only newer/unknown local docs dirty. */
  async function commitJoin(): Promise<Session> {
    guard();
    const st = staging;
    if (!st) throw new SyncError("pair-failed");
    try {
      const s = await exclusive(async () => {
        guard();
        if (staging !== st) throw new SyncError("pair-failed");
        if (creds) throw new SyncError("already-paired", { detail: creds.space === st.session.space ? "same-space" : null });
        if (loadCreds(storage) !== null) {
          halt("changed-elsewhere");
          throw new SyncError("changed-elsewhere");
        }
        store.applyRemote(st.docs);
        const next: Creds = { v: 2, space: st.session.space, master: st.session.master, cursor: st.preview.rev, pairedAt: iso(), reader, known };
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
        return current;
      });
      void request();
      return s;
    } catch (e) {
      throw asSyncError(e);
    }
  }

  /**
   * Stop syncing on this device. `wipe` first deletes the server copy, which
   * must succeed (else this rejects and the device stays paired); a space that
   * is already gone (28000) counts as deleted. Local data always stays.
   */
  async function leave(wipe: boolean): Promise<void> {
    try {
      await exclusive(async () => {
        guard();
        cancelJoin();
        if (corrupt) {
          clearCorruptCreds(storage);
          corrupt = false;
          registries.clear();
          publish({ ...SYNC_OFF });
          return;
        }
        if (!creds) {
          publish({ ...SYNC_OFF });
          return;
        }
        if (wipe) {
          if (!cryptoOk()) throw new SyncError("unsupported");
          const keys = await keysFor(creds.master);
          guard();
          try {
            await transport.deleteSpace(creds.space, keys.auth);
          } catch (e) {
            if (!(e instanceof SyncError && e.kind === "auth")) throw e;
          }
          guard();
        }
        forgetLocal();
      });
    } catch (e) {
      throw asSyncError(e);
    }
  }

  /** "Koppeling herstellen" (corrupt creds) and "Opnieuw koppelen" (auth): forget the creds, keep the data. */
  function forget(): Promise<void> {
    return leave(false);
  }

  /**
   * "Apparaat kwijt? Maak een nieuwe sleutel" (§5.8): pull with the old
   * session, push everything into a NEW space under a fresh M, delete the old
   * space, then switch. A failure before the old space is deleted deletes the
   * new space and keeps the old creds. Once the new space holds everything, it
   * is never deleted because deleting the OLD one failed: the answer to that
   * delete may be lost after the server already deleted it (timeout, dropped
   * connection, a proxy 5xx). Then `check(old)` decides: gone (28000) ⇒
   * switch; still there ⇒ roll back as before; unknown ⇒ keep both spaces,
   * keep the old creds and let the user try again.
   */
  async function rotate(): Promise<Session> {
    let result: Session;
    try {
      result = await exclusive(async () => {
        guard();
        if (!creds) throw new SyncError(corrupt ? "corrupt-creds" : "auth");
        if (!cryptoOk()) throw new SyncError("unsupported");
        if (!current) throw noCycleError();
        if (env.online && !env.online()) throw new SyncError("offline");
        const old = current;
        const oldId = credsId(creds)!;
        publish({ phase: "syncing" });
        try {
          await pullPhase(old, undefined, false);
        } catch (e) {
          throw e instanceof Stale ? new SyncError(halted ?? "changed-elsewhere") : e;
        }
        const master = newMaster();
        const keys = await keysFor(master);
        const { space } = await transport.createSpace(keys.auth);
        const fresh = makeSession(space, master, keys, epoch);
        let rev = 0;
        const pushed = new Map<OutboxKey, string>();
        const send = async (batch: PushItem[]) => {
          if (!batch.length) return;
          const res = await transport.push(space, keys.auth, batch.map((b) => b.wire));
          check(fresh);
          if (res.results.length !== batch.length) throw new SyncError("server", { code: "PUSH_RESULTS" });
          res.results.forEach((r, i) => {
            if (r !== "ok") throw new SyncError(r === "clock" || r === "quota" ? r : "server", { code: `PUSH_${r}` });
            pushed.set(batch[i].key, batch[i].wire.updated_at);
          });
          rev = res.rev;
        };
        try {
          let batch: PushItem[] = [];
          let bytes = 2;
          for (const key of allKeys(store.getState().db)) {
            const ref = parseKey(key)!;
            const doc = canonicalDoc(ref);
            if (!doc || doc.id !== ref.id) continue;
            const synced = toSynced(ref.coll, doc);
            let wire = await seal(fresh, ref.coll, synced);
            check(fresh);
            if (wire.blob.length > MAX_BLOB && synced.deletedAt && !synced.purged) wire = await seal(fresh, ref.coll, purgedForm(synced));
            check(fresh);
            if (wire.blob.length > MAX_BLOB) {
              registries.setTooLarge(key, { coll: ref.coll, id: ref.id, title: titleOf(ref.coll, doc) });
              continue;
            }
            const item: PushItem = { key, ref, wire, size: JSON.stringify(wire).length + 1 };
            if (batch.length >= PUSH_MAX_ITEMS || (batch.length && bytes + item.size > PUSH_MAX_BYTES)) {
              await send(batch);
              batch = [];
              bytes = 2;
            }
            batch.push(item);
            bytes += item.size;
          }
          await send(batch);
          // Last chance to notice another window's change before the old space is deleted.
          const stored = loadCreds(storage);
          if (stored === "corrupt" || !sameId(credsId(stored), oldId)) {
            halt("changed-elsewhere");
            throw new Stale();
          }
        } catch (e) {
          await transport.deleteSpace(space, keys.auth).catch(() => {});
          if (e instanceof Stale) throw new SyncError(halted ?? "changed-elsewhere");
          throw e;
        }
        const isAuth = (e: unknown) => e instanceof SyncError && e.kind === "auth";
        try {
          await transport.deleteSpace(old.space, old.auth);
        } catch (e) {
          if (!isAuth(e)) {
            // No answer we can trust: does the old space still exist?
            let oldExists: boolean;
            try {
              await transport.check(old.space, old.auth);
              oldExists = true;
            } catch (c) {
              if (!isAuth(c)) throw e; // unknown: keep both spaces and the old creds
              oldExists = false;
            }
            if (oldExists) {
              await transport.deleteSpace(space, keys.auth).catch(() => {});
              throw e;
            }
          }
          // 28000: the old space is already gone, so the new one is the only copy left.
        }
        const next: Creds = { v: 2, space, master, cursor: rev, pairedAt: iso(), reader, known };
        if (!saveCreds(storage, next, oldId)) {
          // Another window changed the pairing while the old space was being deleted.
          await transport.deleteSpace(space, keys.auth).catch(() => {});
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
    } catch (e) {
      void request(); // the old pairing keeps syncing (and restores the status)
      throw asSyncError(e);
    }
    void request();
    return result;
  }

  return {
    start,
    stop,
    schedulePush,
    /** "Nu synchroniseren": run a cycle; never rejects (the outcome is in the store's sync status). */
    syncNow: (): Promise<void> => request().then(() => undefined),
    /** Run a cycle and reject with its SyncError. */
    flush,
    /** Resolves once start's key derivation and any running pairing operation are done: the session, or null. */
    ready,
    /** The store's sync status. */
    status: (): SyncInfo => store.getState().sync,
    /** The current session (null while unpaired, starting, broken or stopped). */
    session: (): Session | null => current,
    /** The space id this device is paired with (also while starting); null when unpaired or corrupt. */
    pairedSpace: (): string | null => creds?.space ?? null,
    /**
     * Paired, but this device never pulled a row and still has docs to push: the
     * space was created (or joined while empty) and the awaited first push failed
     * (5xx, timeout, clock). A code must not be shown before that push (§5.6).
     */
    firstPushPending: (): boolean => !!creds && creds.cursor === 0 && outbox.size > 0,
    /** The transport (S3: `transport.client.rpc(...)` for the relay functions). */
    transport,
    createSpace,
    prepareJoin,
    commitJoin,
    cancelJoin,
    leave,
    forget,
    rotate,
    /** Tests: resolves when no cycle and no exclusive operation is running or queued. */
    async idle(): Promise<void> {
      for (let i = 0; i < 10_000; i++) {
        if (!loop && held === 0 && !again) return;
        await adminTail;
        await (loop ?? Promise.resolve()).catch(() => {});
        await new Promise((r) => setTimeout(r, 0));
      }
      throw new Error("sync engine did not settle");
    },
  };
}

export type SyncEngine = ReturnType<typeof createSync>;
export type { ItemRef };
