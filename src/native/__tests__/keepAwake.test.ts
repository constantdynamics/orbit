// keepAwake (PROTOCOL §6.6): native call in the app; Screen Wake Lock on the web, re-acquired when the
// page becomes visible again; failures ignored.
import { describe, expect, it } from "vitest";
import { createKeepAwake, type KeepAwakeEnv } from "../keepAwake";

function fakeWeb(opts: { fail?: boolean } = {}) {
  const log: string[] = [];
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const sentinels: EventTarget[] = [];
  const env: KeepAwakeEnv = {
    native: false,
    nativeKeepAwake: async () => void log.push("native"),
    wakeLock: {
      async request() {
        if (opts.fail) throw new DOMException("no", "NotAllowedError");
        log.push("request");
        const s = Object.assign(new EventTarget(), {
          async release() {
            log.push("release");
            s.dispatchEvent(new Event("release"));
          },
        });
        sentinels.push(s);
        return s;
      },
    },
    document: doc as unknown as KeepAwakeEnv["document"],
  };
  return { env, log, doc, sentinels };
}

describe("keepAwake", () => {
  it("calls the native plugin in the app", async () => {
    const calls: boolean[] = [];
    const k = createKeepAwake(() => ({ native: true, nativeKeepAwake: async (on) => void calls.push(on), wakeLock: null, document: null }));
    await k(true);
    await k(false);
    expect(calls).toEqual([true, false]);
  });

  it("web: requests a screen wake lock, re-acquires it after the page was hidden, releases on off", async () => {
    const w = fakeWeb();
    const k = createKeepAwake(() => w.env);
    await k(true);
    await k(true); // already held: no second request
    expect(w.log).toEqual(["request"]);
    // The browser drops the lock when the page is hidden …
    w.doc.visibilityState = "hidden";
    w.sentinels[0].dispatchEvent(new Event("release"));
    w.doc.dispatchEvent(new Event("visibilitychange"));
    // … and it is taken again once the page is visible.
    w.doc.visibilityState = "visible";
    w.doc.dispatchEvent(new Event("visibilitychange"));
    await new Promise((r) => setTimeout(r, 0));
    expect(w.log).toEqual(["request", "request"]);
    await k(false);
    expect(w.log).toEqual(["request", "request", "release"]);
    w.doc.dispatchEvent(new Event("visibilitychange"));
    await new Promise((r) => setTimeout(r, 0));
    expect(w.log).toHaveLength(3); // off: no re-acquire
  });

  it("ignores failures and browsers without the API", async () => {
    const w = fakeWeb({ fail: true });
    await expect(createKeepAwake(() => w.env)(true)).resolves.toBeUndefined();
    await expect(createKeepAwake(() => ({ ...w.env, wakeLock: null }))(true)).resolves.toBeUndefined();
  });
});
