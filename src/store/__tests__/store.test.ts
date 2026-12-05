// Store changes for E2E sync (PROTOCOL §5.5, §5.9): Tx.put stamping, LWW with
// tie adoption, purged tombstones, device-local settings, housekeep.
import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyCollections, SEED_TIME } from "@/domain/seed";
import type { Collections } from "@/domain/types";
import { DEVICE_DEFAULTS, loadDevice, overlayDevice, splitSettingsPatch, stripDevice } from "../device";
import { housekeep, normalizeDb } from "../persist";
import { type AnyDoc, createStore, nextStamp, type OutboxKey } from "../store";
import { MemoryStorage } from "@/sync/testing/memoryStorage";

const DAY = 86_400_000;

function fresh() {
  const store = createStore();
  store.hydrate(emptyCollections());
  const committed: OutboxKey[] = [];
  store.onCommit((keys) => committed.push(...keys));
  return { store, committed };
}

const task = (id: string, over: Partial<AnyDoc> = {}): AnyDoc => ({ id, createdAt: "2026-12-01T10:00:00.000Z", updatedAt: "2026-12-01T10:00:00.000Z", deletedAt: null, title: id, ...over });

afterEach(() => {
  vi.useRealTimers();
});

describe("Tx.put stamps max(now, before + 1 ms)", () => {
  it("uses now, and never goes backwards (clock skew)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { store } = fresh();
    vi.setSystemTime(new Date("2026-12-05T10:00:00.000Z"));
    store.transact((tx) => tx.put("tasks", task("t")));
    expect(store.getState().db.tasks.t.updatedAt).toBe("2026-12-05T10:00:00.000Z");
    // Same millisecond: still strictly later.
    store.transact((tx) => tx.patch("tasks", "t", { title: "x" }));
    expect(store.getState().db.tasks.t.updatedAt).toBe("2026-12-05T10:00:00.001Z");
    // The clock jumps back an hour: the next edit still beats the version it was based on.
    vi.setSystemTime(new Date("2026-12-05T09:00:00.000Z"));
    store.transact((tx) => tx.patch("tasks", "t", { title: "y" }));
    expect(store.getState().db.tasks.t.updatedAt).toBe("2026-12-05T10:00:00.002Z");
  });

  it("several puts of one doc in one transaction stamp from the version the transaction started with", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-05T10:00:00.000Z"));
    const { store } = fresh();
    store.transact((tx) => tx.put("tasks", task("t", { updatedAt: "2026-12-05T11:00:00.000Z" })));
    const before = store.getState().db.tasks.t.updatedAt;
    store.transact((tx) => {
      tx.patch("tasks", "t", { title: "a" });
      tx.patch("tasks", "t", { title: "b" });
    });
    const after = store.getState().db.tasks.t;
    expect(after.title).toBe("b");
    expect(after.updatedAt).toBe(new Date(Date.parse(before) + 1).toISOString());
  });

  it("`after` forces the stamp past another timestamp (skip repair)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-05T10:00:00.000Z"));
    const { store } = fresh();
    store.transact((tx) => tx.put("tasks", task("t"), { after: "2026-12-05T10:30:00.000Z" }));
    expect(store.getState().db.tasks.t.updatedAt).toBe("2026-12-05T10:30:00.001Z");
  });

  it("nextStamp", () => {
    expect(nextStamp("2026-12-05T10:00:00.000Z")).toBe("2026-12-05T10:00:00.000Z");
    expect(nextStamp("2026-12-05T10:00:00.000Z", "2026-12-05T10:00:00.000Z")).toBe("2026-12-05T10:00:00.001Z");
    expect(nextStamp("2026-12-05T10:00:00.000Z", "2026-12-04T10:00:00.000Z")).toBe("2026-12-05T10:00:00.000Z");
    expect(nextStamp("2026-12-05T10:00:00.000Z", "garbage")).toBe("2026-12-05T10:00:00.000Z");
    expect(nextStamp("2026-12-05T10:00:00.000Z", null, "2026-12-06T00:00:00.000Z")).toBe("2026-12-06T00:00:00.001Z");
  });
});

describe("applyRemote", () => {
  it("newer wins, older is ignored, an exact tie adopts the remote copy; nothing is marked dirty", () => {
    const { store, committed } = fresh();
    store.applyRemote([{ coll: "tasks", doc: task("t", { title: "local" }) }]);
    expect(store.applyRemote([{ coll: "tasks", doc: task("t", { title: "older", updatedAt: "2026-11-01T00:00:00.000Z" }) }])).toBe(0);
    expect(store.getState().db.tasks.t.title).toBe("local");
    expect(store.applyRemote([{ coll: "tasks", doc: task("t", { title: "tie" }) }])).toBe(1);
    expect(store.getState().db.tasks.t.title).toBe("tie");
    expect(store.applyRemote([{ coll: "tasks", doc: task("t", { title: "tie" }) }])).toBe(0); // identical: no-op
    expect(store.applyRemote([{ coll: "tasks", doc: task("t", { title: "newer", updatedAt: "2026-12-02T00:00:00.000Z" }) }])).toBe(1);
    expect(store.getState().db.tasks.t).toMatchObject({ title: "newer", updatedAt: "2026-12-02T00:00:00.000Z" });
    expect(committed).toEqual([]);
  });

  it("a purged tombstone removes an older local doc, never a newer one, never a singleton", () => {
    const { store } = fresh();
    store.applyRemote([{ coll: "tasks", doc: task("old") }, { coll: "tasks", doc: task("new", { updatedAt: "2026-12-03T00:00:00.000Z" }) }]);
    const purged = (id: string) => ({ id, createdAt: "2026-12-01T10:00:00.000Z", updatedAt: "2026-12-02T00:00:00.000Z", deletedAt: "2026-11-01T00:00:00.000Z", purged: true });
    store.applyRemote([
      { coll: "tasks", doc: purged("old") },
      { coll: "tasks", doc: purged("new") },
      { coll: "tasks", doc: purged("never-seen") },
      { coll: "settings", doc: { ...purged("settings") } },
    ]);
    const db = store.getState().db;
    expect(db.tasks.old).toBeUndefined();
    expect(db.tasks.new).toBeDefined();
    expect(db.tasks["never-seen"]).toBeUndefined();
    expect((db.meta.settings as AnyDoc).purged).toBeUndefined();
  });

  it("the content-free echo of this device's own too-large deletion keeps the local tombstone (trash content)", () => {
    const at = "2026-12-02T00:00:00.000Z";
    const purged = (id: string) => ({ id, createdAt: "2026-12-01T10:00:00.000Z", updatedAt: at, deletedAt: at, purged: true });
    const store = createStore();
    const local = emptyCollections();
    local.tasks = {
      mine: task("mine", { updatedAt: at, deletedAt: at, notes: "x".repeat(10) }),
      live: task("live", { updatedAt: at }),
      gone: purged("gone"),
    } as never;
    store.hydrate(local);
    store.applyRemote([
      { coll: "tasks", doc: purged("mine") },
      { coll: "tasks", doc: purged("live") },
      { coll: "tasks", doc: purged("gone") },
    ]);
    const db = store.getState().db;
    expect(db.tasks.mine).toMatchObject({ deletedAt: at, notes: "xxxxxxxxxx" });
    expect((db.tasks.mine as AnyDoc).purged).toBeUndefined();
    expect(db.tasks.live).toBeUndefined(); // a live doc at the same stamp: the deletion wins
    expect(db.tasks.gone).toBeUndefined(); // already purged locally: dropped
  });

  it("remote settings get this device's local fields overlaid", () => {
    const { store } = fresh();
    store.setDevice({ onboarded: true, notifyEnabled: true });
    const remote = { ...stripDevice(store.getState().db.meta.settings), wake: "06:00", updatedAt: "2026-12-02T00:00:00.000Z" };
    store.applyRemote([{ coll: "settings", doc: remote }]);
    const s = store.getState().db.meta.settings;
    expect(s).toMatchObject({ wake: "06:00", onboarded: true, updatedAt: "2026-12-02T00:00:00.000Z" });
    expect(s.notify.enabled).toBe(true);
  });
});

describe("device-local settings (onboarded, notify.enabled)", () => {
  it("never stamp the synced settings doc and never reach the outbox", () => {
    const { store, committed } = fresh();
    const seen: unknown[] = [];
    store.onDevice((d) => seen.push(d));
    store.updateSettings({ onboarded: true });
    store.updateSettings({ notify: { ...store.getState().db.meta.settings.notify, enabled: true } });
    const s = store.getState().db.meta.settings;
    expect(s.onboarded).toBe(true);
    expect(s.notify.enabled).toBe(true);
    expect(s.updatedAt).toBe(SEED_TIME);
    expect(store.getState().db.meta.timer.updatedAt).toBe(SEED_TIME);
    expect(committed).toEqual([]);
    expect(seen).toEqual([
      { onboarded: true, notifyEnabled: false },
      { onboarded: true, notifyEnabled: true },
    ]);
  });

  it("a mixed patch stamps only for the synced part; the overlay survives other transactions", () => {
    const { store, committed } = fresh();
    store.updateSettings({ onboarded: true, wake: "06:15" });
    expect(committed).toEqual(["settings/settings"]);
    const s = store.getState().db.meta.settings;
    expect(s.updatedAt > SEED_TIME).toBe(true);
    expect(s).toMatchObject({ onboarded: true, wake: "06:15" });
    // A transaction cannot write device-local fields (they are re-overlaid).
    store.transact((tx) => tx.setSettings({ onboarded: false, focusMinutes: 30 }));
    expect(store.getState().db.meta.settings).toMatchObject({ onboarded: true, focusMinutes: 30 });
    // Unchanged synced values stamp nothing.
    committed.length = 0;
    store.updateSettings({ wake: "06:15", notify: { ...store.getState().db.meta.settings.notify } });
    expect(committed).toEqual([]);
  });

  it("splitSettingsPatch / overlay / strip", () => {
    const cur = emptyCollections().meta.settings;
    expect(splitSettingsPatch(cur, { onboarded: true, notify: { ...cur.notify, enabled: true, prep: false } })).toEqual({
      device: { onboarded: true, notifyEnabled: true },
      synced: { notify: { ...cur.notify, prep: false } },
    });
    const overlaid = overlayDevice(cur, { onboarded: true, notifyEnabled: true });
    expect(overlaid.updatedAt).toBe(cur.updatedAt);
    expect(stripDevice(overlaid)).toEqual(cur);
    expect(overlayDevice(cur, DEVICE_DEFAULTS)).toBe(cur);
  });

  it("the device record is migrated once from the existing settings doc", () => {
    const storage = new MemoryStorage();
    const settings = { ...emptyCollections().meta.settings, onboarded: true };
    expect(loadDevice(storage, "dev", settings)).toEqual({ onboarded: true, notifyEnabled: false });
    expect(JSON.parse(storage.getItem("dev")!)).toEqual({ v: 1, onboarded: true, notifyEnabled: false });
    // Later the stored record wins, whatever the settings doc says.
    expect(loadDevice(storage, "dev", { ...settings, onboarded: false })).toEqual({ onboarded: true, notifyEnabled: false });
    storage.setItem("dev", "{");
    expect(loadDevice(storage, "dev", settings).onboarded).toBe(true);
  });
});

describe("housekeep (§5.9)", () => {
  const now = Date.parse("2026-12-05T10:00:00.000Z");
  const dead = new Date(now - 31 * DAY).toISOString();
  function db(): Collections {
    const d = emptyCollections();
    d.tasks = {
      gone: task("gone", { deletedAt: dead, updatedAt: dead, title: "geheim" }),
      recent: task("recent", { deletedAt: new Date(now - DAY).toISOString() }),
      live: task("live"),
    } as unknown as Collections["tasks"];
    return d;
  }

  it("unpaired: drops long-dead tombstones and their outbox entries", () => {
    const outbox = new Set<string>(["tasks/gone"]);
    const out = housekeep(db(), outbox, now, false);
    expect(Object.keys(out.tasks).sort()).toEqual(["live", "recent"]);
    expect(outbox.size).toBe(0);
  });

  it("paired: replaces them by a content-free tombstone that syncs, then drops it once pushed", () => {
    const outbox = new Set<string>();
    const out = housekeep(db(), outbox, now, true);
    expect(out.tasks.gone).toEqual({ id: "gone", createdAt: "2026-12-01T10:00:00.000Z", updatedAt: new Date(now).toISOString(), deletedAt: dead, purged: true });
    expect(JSON.stringify(out.tasks.gone)).not.toContain("geheim");
    expect(outbox.has("tasks/gone")).toBe(true);
    // Still queued: kept.
    expect(housekeep(out, outbox, now + 1000, true).tasks.gone).toBeDefined();
    // Pushed: dropped.
    outbox.clear();
    expect(housekeep(out, outbox, now + 1000, true).tasks.gone).toBeUndefined();
  });

  it("old per-day records are purged the same way", () => {
    const d = emptyCollections();
    const old = new Date(now - 61 * DAY).toISOString();
    d.dayPlans = { "2026-10-01": { id: "2026-10-01", createdAt: old, updatedAt: old, deletedAt: null } as never };
    const outbox = new Set<string>();
    const out = housekeep(d, outbox, now, true);
    expect(out.dayPlans["2026-10-01"]).toMatchObject({ purged: true, deletedAt: new Date(now).toISOString() });
    expect(outbox.has("dayPlans/2026-10-01")).toBe(true);
  });

  it("per-day records age by the day they are about, not by updatedAt: a skip planned months ahead survives", () => {
    const at = (iso: string) => Date.parse(iso);
    const made = "2026-12-05T10:00:00.000Z"; // planned in December…
    const meta = { createdAt: made, updatedAt: made, deletedAt: null };
    const d = emptyCollections();
    d.exceptions = {
      skip: { id: "skip", momentId: "m-1", date: "2027-02-20", skip: true, change: null, ...meta },
      moved: { id: "moved", momentId: "m-1", date: "2026-09-01", skip: false, change: { date: "2027-01-10" }, ...meta },
      past: { id: "past", momentId: "m-1", date: "2026-11-01", skip: true, change: null, ...meta },
    } as unknown as Collections["exceptions"];
    d.prepChecks = {
      "m-1@2027-02-20": { id: "m-1@2027-02-20", done: ["s"], ...meta },
      "m-1@2026-09-01": { id: "m-1@2026-09-01", done: ["s"], ...meta }, // moved to 2027-01-10
    } as unknown as Collections["prepChecks"];
    d.dayPlans = { "2027-02-20": { id: "2027-02-20", date: "2027-02-20", status: "accepted", items: [], ...meta } } as unknown as Collections["dayPlans"];

    // …and 62 days later, still before most of those days, nothing about the future is purged, paired or not.
    for (const paired of [false, true]) {
      const outbox = new Set<string>();
      const out = housekeep(d, outbox, at("2027-02-05T10:00:00.000Z"), paired);
      expect(Object.keys(out.exceptions).sort()).toEqual(paired ? ["moved", "past", "skip"] : ["moved", "skip"]);
      expect(out.exceptions.skip).toEqual(d.exceptions.skip);
      expect(out.exceptions.moved).toEqual(d.exceptions.moved);
      if (paired) expect(out.exceptions.past).toMatchObject({ purged: true }); // 2026-11-01 is long gone
      expect(out.prepChecks).toEqual(d.prepChecks);
      expect(out.dayPlans).toEqual(d.dayPlans);
      expect([...outbox]).toEqual(paired ? ["exceptions/past"] : []);
    }
    // More than 60 days after the day itself, they go.
    const outbox = new Set<string>();
    const out = housekeep(d, outbox, at("2027-04-22T10:00:00.000Z"), false);
    expect(out.exceptions).toEqual({});
    expect(out.prepChecks).toEqual({});
    expect(out.dayPlans).toEqual({});
    // A record edited recently is kept even when its day is long past.
    const fresh = housekeep(d, new Set(), at("2026-12-06T10:00:00.000Z"), false);
    expect(Object.keys(fresh.exceptions)).toContain("past");
  });
});

describe("normalizeDb", () => {
  it("forces the singletons' fixed ids", () => {
    const raw = emptyCollections();
    (raw.meta.settings as AnyDoc).id = "x";
    (raw.meta.timer as AnyDoc).id = "y";
    const db = normalizeDb(raw);
    expect(db.meta.settings.id).toBe("settings");
    expect(db.meta.timer.id).toBe("timer");
  });
});
