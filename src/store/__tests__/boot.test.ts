// §5.5 acceptance: a fresh db that goes through the real boot() and the
// Welcome actions (dismissal, "Herinneringen aan") keeps settings.updatedAt
// and timer.updatedAt at SEED_TIME, so a fresh device never overrides the
// settings of the space it joins. Runs boot() against stubbed browser globals.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { SEED_TIME } from "@/domain/seed";
import { MemoryStorage } from "@/sync/testing/memoryStorage";

const storage = new MemoryStorage();

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] }); // the timer watchdog and the sync poll never fire
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { localStorage: storage }));
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
});

afterAll(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("boot + Welcome on a fresh device", () => {
  it("never stamps the synced settings or timer docs", async () => {
    const { boot, getSync } = await import("../boot");
    const { actions } = await import("../actions");
    const { store } = await import("../instance");
    const { KEYS } = await import("../persist");
    await boot();
    expect(store.getState().hydrated).toBe(true);
    expect(store.getState().sync.phase).toBe("off");
    expect(getSync()).not.toBeNull();

    const commits: string[] = [];
    store.onCommit((keys) => commits.push(...keys));
    // Welcome: "Herinneringen aan" (permission granted) …
    const n = store.getState().db.meta.settings.notify;
    actions.updateSettings({ notify: { ...n, enabled: true }, onboarded: true });
    // … or dismissing the sheet.
    actions.updateSettings({ onboarded: true });

    const db = store.getState().db;
    expect(db.meta.settings.onboarded).toBe(true);
    expect(db.meta.settings.notify.enabled).toBe(true);
    expect(db.meta.settings.updatedAt).toBe(SEED_TIME);
    expect(db.meta.timer.updatedAt).toBe(SEED_TIME);
    expect(JSON.parse(storage.getItem(KEYS.device)!)).toEqual({ v: 1, onboarded: true, notifyEnabled: true });
    expect(commits).toEqual([]); // nothing marked dirty for sync
  });

  it("registers the browser self-test hook", async () => {
    const w = window as unknown as { orbitSelfTest?: () => Promise<{ ok: boolean }> };
    expect(typeof w.orbitSelfTest).toBe("function");
    expect((await w.orbitSelfTest!()).ok).toBe(true);
  });
});
