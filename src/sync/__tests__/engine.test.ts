// Engine tests (PROTOCOL §9 "Engine"): the real engine against the in-memory
// fake server (§4 semantics) over the real RPC client, MemoryStorage instead of
// localStorage, a deferred transport for epoch races and two engines on one
// storage for the multi-window rules.
import { afterEach, describe, expect, it } from "vitest";
import { emptyCollections, SEED_TIME } from "@/domain/seed";
import type { Collections } from "@/domain/types";
import { KEYS } from "@/store/persist";
import { type AnyDoc, createStore, type OutboxKey, type Store } from "@/store/store";
import { concat, randomBytes, toB64u, utf8 } from "../bytes";
import { aadFor, KNOWN, open as openWire, opaqueKey, seal } from "../codec";
import { createSync, type SyncDeps } from "../engine";
import { SyncError } from "../errors";
import { newMaster, type Session } from "../keys";
import { FakeServer, gate } from "../testing/fakeServer";
import { createStorageHub, MemoryStorage } from "../testing/memoryStorage";
import type { Transport } from "../transport";

const T0 = "2026-12-01T10:00:00.000Z";
const engines: { stop(): void }[] = [];

afterEach(() => {
  engines.splice(0).forEach((e) => e.stop());
});

type DeviceOpts = {
  storage?: MemoryStorage;
  window?: EventTarget;
  transport?: Transport;
  reader?: number;
  known?: number;
  open?: SyncDeps["open"];
  online?: () => boolean;
  /** Reuse a store + outbox (an app update on the same device). */
  reuse?: { store: Store; outbox: Set<OutboxKey> };
  /** Start from this local db (another window of the same origin reads the same local data). */
  db?: Collections;
};

function device(server: FakeServer, o: DeviceOpts = {}) {
  let store: Store;
  let outbox: Set<OutboxKey>;
  if (o.reuse) {
    ({ store, outbox } = o.reuse);
  } else {
    store = createStore();
    store.hydrate(o.db ?? emptyCollections());
    outbox = new Set<OutboxKey>();
    const ob = outbox;
    store.onCommit((keys) => keys.forEach((k) => ob.add(k)));
  }
  const storage = o.storage ?? new MemoryStorage();
  const engine = createSync({
    store,
    outbox,
    persistOutbox: () => storage.setItem(KEYS.outbox, JSON.stringify([...outbox])),
    storage,
    transport: o.transport ?? server.transport(),
    env: { window: o.window, online: o.online },
    reader: o.reader,
    known: o.known,
    open: o.open,
  });
  engines.push(engine);
  const sync = () => store.getState().sync;
  const creds = () => {
    const raw = storage.getItem(KEYS.sync);
    return raw ? (JSON.parse(raw) as { v: number; space: string; master: string; cursor: number; reader: number; known?: number }) : null;
  };
  const task = (id: string) => store.getState().db.tasks[id] as AnyDoc | undefined;
  return { store, outbox, storage, engine, sync, creds, task };
}

type Device = ReturnType<typeof device>;

function putTask(store: Store, id: string, patch: Record<string, unknown> = {}, opts?: { after?: string }) {
  store.transact((tx) => {
    const prev = tx.get("tasks", id);
    tx.put("tasks", { id, createdAt: T0, updatedAt: T0, deletedAt: null, title: id, notes: "", ...prev, ...patch }, opts);
  });
}

async function paired(server: FakeServer, setup?: (d: Device) => void, o: DeviceOpts = {}) {
  const d = device(server, o);
  setup?.(d);
  d.engine.start();
  const s = await d.engine.createSpace();
  return { ...d, session: s };
}

async function joined(server: FakeServer, s: Session, o: DeviceOpts = {}, setup?: (d: Device) => void) {
  const d = device(server, o);
  setup?.(d);
  d.engine.start();
  await d.engine.prepareJoin(s.space, s.master);
  await d.engine.commitJoin();
  await d.engine.idle();
  return d;
}

/** A transport that ignores abort signals (a request that is already on the wire). */
function deaf(t: Transport): Transport {
  return {
    client: t.client,
    createSpace: (a) => t.createSpace(a),
    check: (s, a) => t.check(s, a),
    push: (s, a, docs) => t.push(s, a, docs),
    pull: (s, a, since, limit) => t.pull(s, a, since, limit),
    deleteSpace: (s, a) => t.deleteSpace(s, a),
  };
}

function rewritePush(server: FakeServer, map: (r: string, i: number) => string) {
  return server.use(async (call, next) => {
    const res = await next();
    if (call.fn !== "orbit2_push" || res.status !== 200) return res;
    const body = (await res.json()) as { results: string[]; rev: number };
    return new Response(JSON.stringify({ ...body, results: body.results.map(map) }), { status: 200, headers: { "Content-Type": "application/json" } });
  });
}

const pulls = (server: FakeServer, space: string) => server.log.filter((c) => c.fn === "orbit2_pull" && c.args.p_space === space);
const ticks = async (n = 20) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const kindOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(SyncError);
    return (e as SyncError).kind;
  }
  throw new Error("expected a SyncError");
};

describe("createSpace", () => {
  it("pushes every local doc and awaits that push", async () => {
    const server = new FakeServer();
    const a = device(server);
    putTask(a.store, "t-1");
    putTask(a.store, "t-2");
    a.engine.start();
    expect(a.sync().phase).toBe("off");
    const s = await a.engine.createSpace();
    // Resolved only after the push: every doc is on the server already.
    const db = a.store.getState().db;
    const expected = 2 + Object.keys(db.lists).length + Object.keys(db.categories).length + 2; // + settings, timer
    expect(server.rows(s.space)).toHaveLength(expected);
    expect(a.outbox.size).toBe(0);
    expect(a.creds()).toMatchObject({ v: 2, space: s.space, master: s.master, reader: 1 });
    expect(a.creds()!.cursor).toBe(server.spaces.get(s.space)!.rev);
    expect(a.sync()).toMatchObject({ phase: "idle", paired: true, starting: false, spaceId: s.space, errorKind: null });
    expect(await a.engine.ready()).toBe(a.engine.session());
    // Only ciphertext on the server.
    for (const r of server.rows(s.space)) expect(r.blob).not.toContain("t-1");
  });

  it("refuses when already paired", async () => {
    const server = new FakeServer();
    const a = await paired(server);
    expect(await kindOf(a.engine.createSpace())).toBe("already-paired");
    expect(server.spaces.size).toBe(1);
  });

  it("stays paired and rejects with the push error when the first push hits the quota", async () => {
    const server = new FakeServer();
    server.limits.spaceDocs = 3;
    const a = device(server);
    a.engine.start();
    expect(await kindOf(a.engine.createSpace())).toBe("quota");
    expect(a.sync()).toMatchObject({ phase: "error", errorKind: "quota", paired: true });
    expect(a.creds()).not.toBeNull();
    expect(a.outbox.size).toBeGreaterThan(0);
  });
});

describe("join (two-phase)", () => {
  it("previews, then merges; a fresh device keeps the remote settings", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => {
      putTask(d.store, "t-1", { title: "Boodschappen doen" });
      putTask(d.store, "t-2", { deletedAt: T0 });
      d.store.updateSettings({ wake: "06:30", onboarded: true, notify: { ...d.store.getState().db.meta.settings.notify, enabled: true } });
    });
    const b = device(server);
    b.engine.start();
    const preview = await b.engine.prepareJoin(a.session.space, a.session.master);
    expect(preview).toMatchObject({
      space: a.session.space,
      counts: { tasks: 1, moments: 0, lists: 3 },
      listNames: ["Werk", "Privé", "Boodschappen"],
      skipped: 0,
      newerFormat: false,
      empty: false,
      rev: server.spaces.get(a.session.space)!.rev,
    });
    // Nothing stored before commit.
    expect(b.creds()).toBeNull();
    expect(b.task("t-1")).toBeUndefined();
    await b.engine.commitJoin();
    await b.engine.idle();
    expect(b.task("t-1")!.title).toBe("Boodschappen doen");
    const sb = b.store.getState().db.meta.settings;
    const sa = a.store.getState().db.meta.settings;
    expect(sb.wake).toBe("06:30");
    expect(sb.updatedAt).toBe(sa.updatedAt);
    // Device-local fields never travel.
    expect(sb.onboarded).toBe(false);
    expect(sb.notify.enabled).toBe(false);
    expect(b.creds()).toMatchObject({ space: a.session.space, cursor: preview.rev, reader: 1 });
    // The fresh device had nothing newer: it pushed nothing.
    expect(server.log.filter((c) => c.fn === "orbit2_push" && c.args.p_space === a.session.space)).toHaveLength(1);
    expect(b.outbox.size).toBe(0);
  });

  it("the joining device's real settings win over a fresh space's SEED_TIME settings", async () => {
    const server = new FakeServer();
    const a = await paired(server); // a fresh device creates the space
    const pa = await device(server).engine.prepareJoin(a.session.space, a.session.master);
    expect(pa.empty).toBe(true);
    const b = await joined(server, a.session, {}, (d) => {
      d.store.updateSettings({ wake: "05:45" });
      putTask(d.store, "b-1");
    });
    expect(b.store.getState().db.meta.settings.wake).toBe("05:45");
    expect(b.outbox.size).toBe(0);
    await a.engine.syncNow();
    expect(a.store.getState().db.meta.settings.wake).toBe("05:45");
    expect(a.store.getState().db.meta.settings.updatedAt > SEED_TIME).toBe(true);
    expect(a.task("b-1")).toBeDefined();
  });

  it("refuses a wrong master (pair-failed), an invalid space and an already paired device", async () => {
    const server = new FakeServer();
    const a = await paired(server);
    const b = device(server);
    b.engine.start();
    expect(await kindOf(b.engine.prepareJoin(a.session.space, newMaster()))).toBe("pair-failed");
    expect(await kindOf(b.engine.prepareJoin("NOT-A-SPACE", a.session.master))).toBe("pair-failed");
    const e = await a.engine.prepareJoin(a.session.space, a.session.master).catch((x: SyncError) => x);
    expect(e).toMatchObject({ kind: "already-paired", detail: "same-space" });
    expect(await kindOf(b.engine.commitJoin())).toBe("pair-failed"); // nothing staged
  });

  it("cancelJoin and a newer prepareJoin abort a staging pull; its late answer is dropped", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "a-1"));
    const c = await paired(server, (d) => putTask(d.store, "c-1"));
    const g = gate((call) => call.fn === "orbit2_pull" && call.args.p_space === a.session.space);
    server.use(g.mw);
    const b = device(server, { transport: deaf(server.transport()) });
    b.engine.start();
    const first = b.engine.prepareJoin(a.session.space, a.session.master);
    await g.reached();
    b.engine.cancelJoin();
    const second = b.engine.prepareJoin(c.session.space, c.session.master);
    g.release();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    const p = await second;
    expect(p.space).toBe(c.session.space);
    await b.engine.commitJoin();
    await b.engine.idle();
    expect(b.task("c-1")).toBeDefined();
    expect(b.task("a-1")).toBeUndefined();
    expect(b.creds()!.space).toBe(c.session.space);
  });
});

describe("cycle: pull", () => {
  it("a page with one unreadable row: the rest applies, the row is skipped, the cursor advances", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1"));
    const space = a.session.space;
    // Another device's valid doc and one garbage row in the same page.
    const good = await seal(a.session, "tasks", { id: "t-9", createdAt: T0, updatedAt: "2026-12-02T10:00:00.000Z", deletedAt: null, title: "Van elders" });
    server.putRaw(space, good);
    const badK = await opaqueKey(a.session, "tasks", "nobody-has-this");
    server.putRaw(space, { k: badK, updated_at: "2026-12-02T10:00:00.000Z", blob: `1.${toB64u(randomBytes(40))}` });
    await a.engine.syncNow();
    expect(a.task("t-9")!.title).toBe("Van elders");
    expect(a.sync()).toMatchObject({ phase: "idle", skipped: 1, newerFormat: false });
    expect(a.creds()!.cursor).toBe(server.spaces.get(space)!.rev);
    const reg = JSON.parse(a.storage.getItem(KEYS.syncRegistry)!);
    expect(reg.skips[badK]).toMatchObject({ why: "tag", at: "2026-12-02T10:00:00.000Z" });
    // Fixed later by the server row being overwritten with a readable doc: unskipped.
    server.putRaw(space, await seal(a.session, "tasks", { id: "nobody-has-this", createdAt: T0, updatedAt: "2026-12-02T11:00:00.000Z", deletedAt: null, title: "x" }));
    await a.engine.syncNow();
    expect(a.sync().skipped).toBe(0);
  });

  it("newer-format rows: message, never repaired, recovered after a READER bump", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1", { title: "oud" }));
    const space = a.session.space;
    const localBefore = a.task("t-1")!;
    // A newer Orbit wrote t-1 in "format 2" (here: format-1 bytes under a "2." prefix).
    const later = new Date(Date.parse(localBefore.updatedAt) + 1000).toISOString();
    const w = await seal(a.session, "tasks", { ...localBefore, title: "nieuw", updatedAt: later });
    server.putRaw(space, { ...w, blob: `2.${w.blob.slice(2)}` });
    await a.engine.syncNow();
    await a.engine.idle();
    expect(a.sync()).toMatchObject({ skipped: 0, newerFormat: true });
    expect(a.task("t-1")).toEqual(localBefore); // not repaired, not re-stamped
    expect(a.outbox.has("tasks/t-1")).toBe(false);
    a.engine.stop();

    // App update: this build reads format 2.
    const pullsBefore = pulls(server, space).length;
    const open2: SyncDeps["open"] = (s, row) => openWire(s, row.blob.startsWith("2.") ? { ...row, blob: `1.${row.blob.slice(2)}` } : row, 2);
    const a2 = device(server, { storage: a.storage, reuse: { store: a.store, outbox: a.outbox }, reader: 2, open: open2 });
    a2.engine.start();
    await a2.engine.ready();
    await a2.engine.idle();
    expect(pulls(server, space)[pullsBefore].args.p_since).toBe(0); // full pull because creds.reader < READER
    expect(a2.task("t-1")!.title).toBe("nieuw");
    expect(a2.sync()).toMatchObject({ skipped: 0, newerFormat: false });
    expect(a2.creds()!.reader).toBe(2);
  });

  it("docs of collections this build does not know (a newer Orbit, Tep) are ignored silently", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1"));
    const space = a.session.space;
    // Another app version writes a doc of a collection this build has never heard of.
    const at = "2026-12-05T10:00:00.000Z";
    const k = await opaqueKey(a.session, "habits", "h-1");
    const iv = randomBytes(12);
    const plain = utf8(JSON.stringify({ c: "habits", d: { id: "h-1", createdAt: at, updatedAt: at, deletedAt: null, name: "Lopen" } }));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8(aadFor(k, at)) }, a.session.enc, plain));
    const row = server.putRaw(space, { k, updated_at: at, blob: `1.${toB64u(concat(iv, ct))}` });
    await a.engine.syncNow();
    await a.engine.idle();
    expect(a.sync()).toMatchObject({ phase: "idle", skipped: 0, newerFormat: false, errorKind: null });
    expect(a.creds()!.cursor).toBeGreaterThanOrEqual(row.rev); // never blocks the cursor
    expect(server.rows(space).some((r) => r.k === k)).toBe(true); // and nobody "repairs" it away
    expect(a.outbox.size).toBe(0);
  });

  it("a 2.1 pairing record (no `known`) gets one full pull: docs of the new collections that 2.1 skipped arrive", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1"));
    const space = a.session.space;
    expect(a.creds()!.known).toBe(KNOWN);
    // Tep (or a 2.2 device) writes a note; Orbit 2.1 on device a pulled past it without being able to read it.
    const at = "2026-12-05T10:00:00.000Z";
    const w = await seal(a.session, "notes", { id: "n-1", createdAt: at, updatedAt: at, deletedAt: null, text: "Bellen", source: "tep", taskId: null } as AnyDoc);
    const row = server.putRaw(space, w);
    a.engine.stop();
    const rec = JSON.parse(a.storage.getItem(KEYS.sync)!) as Record<string, unknown>;
    delete rec.known;
    a.storage.setItem(KEYS.sync, JSON.stringify({ ...rec, cursor: row.rev }));
    expect(a.store.getState().db.notes["n-1"]).toBeUndefined();

    // The update to 2.2 starts with a full pull once.
    const pullsBefore = pulls(server, space).length;
    const a2 = device(server, { storage: a.storage, reuse: { store: a.store, outbox: a.outbox } });
    a2.engine.start();
    await a2.engine.ready();
    await a2.engine.idle();
    expect(pulls(server, space)[pullsBefore].args.p_since).toBe(0);
    expect(a2.store.getState().db.notes["n-1"]).toMatchObject({ text: "Bellen", source: "tep" });
    expect(a2.creds()!.known).toBe(KNOWN);
    // Later cycles pull from the cursor again.
    const n = pulls(server, space).length;
    await a2.engine.syncNow();
    expect(pulls(server, space)[n].args.p_since).toBe(a2.creds()!.cursor);
  });

  it("a local edit waiting in the outbox is never overwritten by a pull", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1"));
    const b = await joined(server, a.session);
    putTask(b.store, "t-1", { title: "B" });
    await b.engine.syncNow();
    const g = gate((c) => c.fn === "orbit2_push");
    const off = server.use(g.mw);
    putTask(a.store, "t-1", { title: "A" }); // newer than B's
    const run = a.engine.syncNow();
    await g.reached();
    off();
    g.release();
    await run;
    await a.engine.idle();
    expect(a.task("t-1")!.title).toBe("A");
    await b.engine.syncNow();
    expect(b.task("t-1")!.title).toBe("A");
  });
});

describe("cycle: push results", () => {
  it("invalid: removed from the outbox and counted as unsynced", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1"));
    const off = rewritePush(server, () => "invalid");
    putTask(a.store, "t-1", { title: "x" });
    await a.engine.flush();
    expect(a.outbox.has("tasks/t-1")).toBe(false);
    expect(a.sync().unsynced).toBe(1);
    off();
    putTask(a.store, "t-1", { title: "y" });
    await a.engine.flush();
    expect(a.sync().unsynced).toBe(0);
  });

  it("clock: kept in the outbox, status `clock`, recovers when the clock is right", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1"));
    server.now = () => Date.now() - 3_600_000; // the device runs an hour ahead of the server
    putTask(a.store, "t-1", { title: "x" });
    putTask(a.store, "t-2");
    expect(await kindOf(a.engine.flush())).toBe("clock");
    expect(a.outbox.has("tasks/t-1")).toBe(true);
    expect(a.outbox.has("tasks/t-2")).toBe(true);
    expect(a.sync()).toMatchObject({ phase: "error", errorKind: "clock" });
    server.now = () => Date.now();
    await a.engine.flush();
    expect(a.outbox.size).toBe(0);
    expect(a.sync()).toMatchObject({ phase: "idle", errorKind: null });
  });

  it("quota: kept in the outbox, status `quota`", async () => {
    const server = new FakeServer();
    const a = await paired(server);
    server.limits.spaceBytes = server.spaces.get(a.session.space)!.bytes;
    putTask(a.store, "t-big", { notes: "x".repeat(2000) });
    expect(await kindOf(a.engine.flush())).toBe("quota");
    expect(a.outbox.has("tasks/t-big")).toBe(true);
    expect(a.sync().errorKind).toBe("quota");
  });

  it("too large: stays in the outbox, out of the batch, listed by title; a deletion still travels content-free", async () => {
    const server = new FakeServer();
    const a = await paired(server);
    const b = await joined(server, a.session);
    putTask(a.store, "t-big", { title: "Notities", notes: "x".repeat(70_000) });
    putTask(a.store, "t-small");
    await a.engine.flush();
    expect(a.outbox.has("tasks/t-big")).toBe(true);
    expect(a.outbox.has("tasks/t-small")).toBe(false);
    expect(a.sync().tooLarge).toEqual([{ coll: "tasks", id: "t-big", title: "Notities" }]);
    const k = await opaqueKey(a.session, "tasks", "t-big");
    expect(server.spaces.get(a.session.space)!.docs.has(k)).toBe(false);
    // Shrunk: synced and cleared.
    putTask(a.store, "t-big", { notes: "kort" });
    await a.engine.flush();
    expect(a.sync().tooLarge).toEqual([]);
    await b.engine.syncNow();
    expect(b.task("t-big")!.notes).toBe("kort");
    // Grows again and is deleted while too large: the other device still gets the deletion.
    putTask(a.store, "t-big", { notes: "y".repeat(70_000) });
    a.store.transact((tx) => tx.remove("tasks", "t-big"));
    await a.engine.flush();
    expect(a.outbox.has("tasks/t-big")).toBe(false);
    await b.engine.syncNow();
    expect(b.task("t-big")).toBeUndefined(); // purged form ⇒ removed
  });

  it("stale ⇒ the pull of that cycle is a full pull", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1"));
    const b = await joined(server, a.session);
    // B's edit carries a timestamp a minute ahead (its clock runs fast, still within the server's 5 min).
    putTask(b.store, "t-1", { title: "B" }, { after: new Date(Date.now() + 60_000).toISOString() });
    await b.engine.flush();
    putTask(a.store, "t-1", { title: "A" }); // stamped "now": older than B's
    const n = pulls(server, a.session.space).length;
    await a.engine.flush();
    const after = pulls(server, a.session.space).slice(n);
    expect(after[0].args.p_since).toBe(0);
    expect(a.task("t-1")!.title).toBe("B");
    expect(a.outbox.size).toBe(0);
  });
});

describe("epoch: leave and join in the middle of a cycle", () => {
  it("leave waits for an in-flight cycle that ignores abort; its late answer writes nothing", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1"), {});
    const b = await joined(server, a.session, { transport: deaf(server.transport()) });
    putTask(a.store, "late");
    await a.engine.flush();
    const g = gate((c) => c.fn === "orbit2_pull");
    server.use(g.mw);
    const cycle = b.engine.syncNow();
    await g.reached();
    let left = false;
    const leaving = b.engine.leave(false).then(() => (left = true));
    await ticks();
    expect(left).toBe(false); // waits for the in-flight cycle
    g.release();
    await leaving;
    await cycle;
    expect(b.task("late")).toBeUndefined();
    expect(b.creds()).toBeNull();
    expect(b.storage.getItem(KEYS.syncRegistry)).toBeNull();
    expect(b.sync()).toMatchObject({ phase: "off", paired: false, spaceId: null });
    expect(b.task("t-1")).toBeDefined(); // local data stays
  });

  it("leave then join another space while the old cycle hangs: nothing of the old space lands", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1"));
    const c = await paired(server, (d) => putTask(d.store, "c-1"));
    const b = await joined(server, a.session, { transport: deaf(server.transport()) });
    putTask(a.store, "late");
    await a.engine.flush();
    const g = gate((call) => call.fn === "orbit2_pull" && call.args.p_space === a.session.space);
    server.use(g.mw);
    const cycle = b.engine.syncNow();
    await g.reached();
    const flow = (async () => {
      await b.engine.leave(false);
      await b.engine.prepareJoin(c.session.space, c.session.master);
      await b.engine.commitJoin();
    })();
    await ticks();
    g.release();
    await flow;
    await cycle;
    await b.engine.idle();
    expect(b.task("late")).toBeUndefined();
    expect(b.task("c-1")).toBeDefined();
    expect(b.creds()).toMatchObject({ space: c.session.space });
    expect(b.creds()!.cursor).toBe(server.spaces.get(c.session.space)!.rev);
  });

  it("an aborted cycle (transport honours abort) is not an error", async () => {
    const server = new FakeServer();
    const a = await paired(server);
    const g = gate((c) => c.fn === "orbit2_pull");
    const off = server.use(g.mw);
    const cycle = a.engine.syncNow();
    await g.reached();
    await a.engine.leave(false);
    await cycle;
    off();
    g.release();
    expect(a.sync()).toMatchObject({ phase: "off", errorKind: null });
  });
});

describe("two windows on one storage", () => {
  async function twoWindows() {
    const server = new FakeServer();
    const hub = createStorageHub();
    const w1 = hub.window();
    const w2 = hub.window();
    const one = await paired(server, (d) => putTask(d.store, "t-1"), { storage: w1.storage, window: w1.window });
    const two = device(server, { storage: w2.storage, window: w2.window, db: one.store.getState().db });
    two.engine.start();
    await two.engine.ready();
    await two.engine.idle();
    return { server, hub, one, two };
  }

  it("cursor-only writes of another window are ignored", async () => {
    const { one, two } = await twoWindows();
    expect(two.task("t-1")).toBeDefined();
    putTask(two.store, "t-2");
    await two.engine.flush();
    await one.engine.flush();
    expect(one.sync().errorKind).toBeNull();
    expect(one.task("t-2")).toBeDefined();
  });

  it("leave in another window stops this one (changed-elsewhere) and is never undone", async () => {
    const { one, two } = await twoWindows();
    await two.engine.leave(false);
    expect(one.sync()).toMatchObject({ phase: "error", errorKind: "changed-elsewhere" });
    putTask(one.store, "t-3");
    one.engine.schedulePush(0);
    await ticks();
    expect(await kindOf(one.engine.flush())).toBe("changed-elsewhere");
    expect(await kindOf(one.engine.leave(false))).toBe("changed-elsewhere");
    expect(await kindOf(one.engine.rotate())).toBe("changed-elsewhere");
    expect(one.storage.getItem(KEYS.sync)).toBeNull();
  });

  it("a change without a storage event is caught by the compare-and-set", async () => {
    const { server, hub, one } = await twoWindows();
    const other = await paired(server);
    const foreign = other.storage.getItem(KEYS.sync)!;
    hub.map.set(KEYS.sync, foreign); // no event
    expect(await kindOf(one.engine.flush())).toBe("changed-elsewhere");
    expect(hub.map.get(KEYS.sync)).toBe(foreign);
    expect(one.sync().errorKind).toBe("changed-elsewhere");
  });

  it("a pairing created in another window stops an unpaired window's join", async () => {
    const server = new FakeServer();
    const hub = createStorageHub();
    const w1 = hub.window();
    const w2 = hub.window();
    const a = await paired(server);
    const one = device(server, { storage: w1.storage, window: w1.window });
    one.engine.start();
    await one.engine.prepareJoin(a.session.space, a.session.master);
    const two = device(server, { storage: w2.storage, window: w2.window });
    two.engine.start();
    await two.engine.createSpace();
    expect(await kindOf(one.engine.commitJoin())).toBe("changed-elsewhere");
    expect(JSON.parse(hub.map.get(KEYS.sync)!).space).toBe(two.engine.session()!.space);
  });
});

describe("creds on disk", () => {
  it("a legacy record is dropped silently", async () => {
    const server = new FakeServer();
    const storage = new MemoryStorage();
    storage.setItem(KEYS.sync, JSON.stringify({ space: "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11", secret: "oud-geheim" }));
    const d = device(server, { storage });
    d.engine.start();
    expect(d.sync()).toMatchObject({ phase: "off", paired: false, errorKind: null });
    expect(storage.getItem(KEYS.sync)).toBeNull();
    expect(await d.engine.ready()).toBeNull();
  });

  for (const [what, raw] of [
    ["unparseable JSON", "{"],
    ["v:2 with a bad master", JSON.stringify({ v: 2, space: "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11", master: "kort", cursor: 0, pairedAt: "", reader: 1 })],
    ["a future version", JSON.stringify({ v: 3, whatever: true })],
  ] as const) {
    it(`corrupt (${what}): error with a repair action; forget clears it; pairing works after`, async () => {
      const server = new FakeServer();
      const storage = new MemoryStorage();
      storage.setItem(KEYS.sync, raw);
      const d = device(server, { storage });
      putTask(d.store, "t-1");
      d.engine.start();
      expect(d.sync()).toMatchObject({ phase: "error", errorKind: "corrupt-creds", paired: false });
      expect(storage.getItem(KEYS.sync)).toBe(raw); // not deleted behind the user's back
      expect(await kindOf(d.engine.createSpace())).toBe("corrupt-creds");
      expect(await kindOf(d.engine.prepareJoin("a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11", newMaster()))).toBe("corrupt-creds");
      expect(await kindOf(d.engine.flush())).toBe("corrupt-creds");
      await d.engine.forget();
      expect(storage.getItem(KEYS.sync)).toBeNull();
      expect(d.sync()).toMatchObject({ phase: "off", errorKind: null });
      expect(d.task("t-1")).toBeDefined();
      await d.engine.createSpace();
      expect(d.sync().paired).toBe(true);
    });
  }

  it("restarts from stored creds: starting synchronously, then a session", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1"));
    a.engine.stop();
    const b = await joined(server, a.session);
    putTask(b.store, "from-b");
    await b.engine.flush();
    // A reload: same local data, same storage, a new engine.
    const again = device(server, { storage: a.storage, reuse: { store: a.store, outbox: a.outbox } });
    again.engine.start();
    expect(again.sync()).toMatchObject({ phase: "syncing", paired: true, starting: true, spaceId: a.session.space });
    const s = await again.engine.ready();
    expect(s).toMatchObject({ space: a.session.space, auth: a.session.auth });
    await again.engine.idle();
    expect(again.sync()).toMatchObject({ phase: "idle", starting: false });
    expect(again.task("from-b")).toBeDefined();
  });
});

describe("leave, forget and auth", () => {
  it("leave(true) deletes the server copy first; local data stays", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1"));
    await a.engine.leave(true);
    expect(server.spaces.has(a.session.space)).toBe(false);
    expect(a.creds()).toBeNull();
    expect(a.task("t-1")).toBeDefined();
    expect(a.sync().phase).toBe("off");
  });

  it("leave(true) that cannot reach the server keeps the pairing", async () => {
    const server = new FakeServer();
    const a = await paired(server);
    const off = server.use(async (call, next) => {
      if (call.fn === "orbit2_delete_space") throw new TypeError("fetch failed");
      return next();
    });
    expect(await kindOf(a.engine.leave(true))).toBe("offline");
    expect(a.creds()).not.toBeNull();
    expect(server.spaces.has(a.session.space)).toBe(true);
    off();
    await a.engine.flush(); // still syncing
  });

  it("a deleted space gives `auth` on the other device; forget keeps the data", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1"));
    const b = await joined(server, a.session);
    await a.engine.leave(true);
    expect(await kindOf(b.engine.flush())).toBe("auth");
    expect(b.sync()).toMatchObject({ phase: "error", errorKind: "auth", paired: true });
    await b.engine.forget();
    expect(b.sync()).toMatchObject({ phase: "off", paired: false });
    expect(b.task("t-1")).toBeDefined();
  });

  it("leave(true) of a space that is already gone counts as done", async () => {
    const server = new FakeServer();
    const a = await paired(server);
    const b = await joined(server, a.session);
    await a.engine.leave(true);
    await b.engine.leave(true);
    expect(b.creds()).toBeNull();
  });
});

describe("rotate", () => {
  it("moves everything to a new space and deletes the old one", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1"));
    const b = await joined(server, a.session);
    putTask(b.store, "from-b");
    await b.engine.flush();
    const old = a.session;
    const fresh = await a.engine.rotate();
    expect(fresh.space).not.toBe(old.space);
    expect(fresh.master).not.toBe(old.master);
    expect(server.spaces.has(old.space)).toBe(false);
    expect(a.task("from-b")).toBeDefined(); // pulled with the old session first
    const db = a.store.getState().db;
    expect(server.rows(fresh.space)).toHaveLength(Object.keys(db.tasks).length + Object.keys(db.lists).length + Object.keys(db.categories).length + 2);
    expect(a.creds()).toMatchObject({ space: fresh.space, master: fresh.master, cursor: server.spaces.get(fresh.space)!.rev });
    expect(a.engine.session()!.space).toBe(fresh.space);
    await a.engine.idle();
    expect(a.sync()).toMatchObject({ phase: "idle", errorKind: null, spaceId: fresh.space });
    // The lost device can no longer read or write.
    expect(await kindOf(b.engine.flush())).toBe("auth");
    // A device that pairs anew reads everything.
    const c = await joined(server, fresh);
    expect(c.task("from-b")).toBeDefined();
  });

  const rollbacks: [string, (server: FakeServer, old: Session) => void, string, DeviceOpts?][] = [
    ["quota on the new space", (server) => (server.limits.spaceDocs = 3), "quota"],
    [
      "the old space cannot be deleted",
      (server, old) =>
        void server.use(async (call, next) => {
          if (call.fn === "orbit2_delete_space" && call.args.p_space === old.space) return new Response(JSON.stringify({ code: "XX000" }), { status: 500 });
          return next();
        }),
      "server",
    ],
  ];
  for (const [what, breakIt, kind] of rollbacks) {
    it(`rolls back when ${what}: new space deleted, old creds kept`, async () => {
      const server = new FakeServer();
      const a = await paired(server, (d) => putTask(d.store, "t-1"));
      const before = a.creds();
      breakIt(server, a.session);
      expect(await kindOf(a.engine.rotate())).toBe(kind);
      expect([...server.spaces.keys()]).toEqual([a.session.space]);
      expect(a.creds()).toEqual(before);
      await a.engine.idle();
      expect(a.engine.session()!.space).toBe(a.session.space);
    });
  }

  /** delete_space(old) reaches the server (or not), but its answer is lost. */
  function loseOldDelete(server: FakeServer, old: Session, { reaches, checkFails = false }: { reaches: boolean; checkFails?: boolean }) {
    return server.use(async (call, next) => {
      if (call.fn === "orbit2_delete_space" && call.args.p_space === old.space) {
        if (reaches) await next();
        return new Response(JSON.stringify({ code: "57014" }), { status: 500 }); // statement timeout / proxy 5xx
      }
      if (checkFails && call.fn === "orbit2_check" && call.args.p_space === old.space) return new Response("bad gateway", { status: 502 });
      return next();
    });
  }

  it("the old space was deleted but the answer got lost: switches to the new space (never deletes it)", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1"));
    const old = a.session;
    loseOldDelete(server, old, { reaches: true });
    const fresh = await a.engine.rotate();
    expect([...server.spaces.keys()]).toEqual([fresh.space]);
    expect(server.rows(fresh.space).length).toBeGreaterThan(0);
    expect(a.creds()).toMatchObject({ space: fresh.space, master: fresh.master });
    await a.engine.idle();
    expect(a.sync()).toMatchObject({ phase: "idle", errorKind: null, paired: true, spaceId: fresh.space });
  });

  it("the delete of the old space failed and it still exists: rolls back (new space deleted, old creds kept)", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1"));
    const before = a.creds();
    loseOldDelete(server, a.session, { reaches: false });
    expect(await kindOf(a.engine.rotate())).toBe("server");
    expect([...server.spaces.keys()]).toEqual([a.session.space]);
    expect(a.creds()).toEqual(before);
  });

  it("the delete's answer got lost and the check fails too: keeps both spaces and the old creds", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1"));
    const before = a.creds();
    loseOldDelete(server, a.session, { reaches: false, checkFails: true });
    expect(await kindOf(a.engine.rotate())).toBe("server");
    expect(server.spaces.size).toBe(2);
    expect(server.spaces.has(a.session.space)).toBe(true);
    expect(a.creds()).toEqual(before);
  });

  it("requires online", async () => {
    const server = new FakeServer();
    let online = true;
    const a = await paired(server, undefined, { online: () => online });
    online = false;
    expect(await kindOf(a.engine.rotate())).toBe("offline");
    expect(server.spaces.size).toBe(1);
  });
});

describe("P2 repair and content-free tombstones", () => {
  it("an unreadable row of a local doc is overwritten by a re-stamped push", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-1", { title: "mijn taak" }));
    const space = a.session.space;
    const k = await opaqueKey(a.session, "tasks", "t-1");
    const at = new Date(Date.now() + 1000).toISOString();
    server.putRaw(space, { k, updated_at: at, blob: `1.${toB64u(randomBytes(40))}` });
    await a.engine.syncNow();
    await a.engine.idle();
    const local = a.task("t-1")!;
    expect(local.title).toBe("mijn taak");
    expect(local.updatedAt > at).toBe(true);
    const row = server.spaces.get(space)!.docs.get(k)!;
    expect(row.updated_at).toBe(local.updatedAt);
    expect(await openWire(a.session, row)).toMatchObject({ ok: true, doc: { title: "mijn taak" } });
    expect(a.sync().skipped).toBe(0);
    expect(a.outbox.size).toBe(0);
  });

  it("a purged tombstone syncs and removes the doc on the other device", async () => {
    const server = new FakeServer();
    const a = await paired(server, (d) => putTask(d.store, "t-old"));
    const b = await joined(server, a.session);
    expect(b.task("t-old")).toBeDefined();
    a.store.transact((tx) => tx.put("tasks", { id: "t-old", createdAt: T0, updatedAt: T0, deletedAt: T0, purged: true }));
    await a.engine.flush();
    await b.engine.syncNow();
    expect(b.task("t-old")).toBeUndefined();
  });
});

describe("scheduling", () => {
  it("schedulePush runs a cycle after the debounce", async () => {
    const server = new FakeServer();
    const a = await paired(server);
    putTask(a.store, "t-1");
    a.engine.schedulePush(5);
    for (let i = 0; i < 200 && a.outbox.size; i++) await new Promise((r) => setTimeout(r, 2));
    expect(a.outbox.size).toBe(0);
  });

  it("focus and online events trigger a cycle", async () => {
    const server = new FakeServer();
    const win = new EventTarget();
    const a = await paired(server, undefined, { window: win });
    const n = pulls(server, a.session.space).length;
    win.dispatchEvent(new Event("focus"));
    await a.engine.idle();
    win.dispatchEvent(new Event("online"));
    await a.engine.idle();
    expect(pulls(server, a.session.space).length).toBe(n + 2);
  });

  it("concurrent syncNow calls share cycles and never run two at once", async () => {
    const server = new FakeServer();
    const a = await paired(server);
    let inFlight = 0;
    let max = 0;
    server.use(async (_c, next) => {
      max = Math.max(max, ++inFlight);
      try {
        return await next();
      } finally {
        inFlight--;
      }
    });
    await Promise.all([a.engine.syncNow(), a.engine.syncNow(), a.engine.syncNow()]);
    expect(max).toBe(1);
  });
});
