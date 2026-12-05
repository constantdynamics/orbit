// Keep the screen on while a pairing code is shown (PROTOCOL §6.6).
//   Android app: OrbitNative.keepAwake({on}) (FLAG_KEEP_SCREEN_ON on the activity window, UI thread).
//   Web:         navigator.wakeLock.request("screen"), re-acquired on visibilitychange → visible (the browser
//                drops the lock whenever the page is hidden), released on off.
// Every failure is ignored: a screen that turns off only slows pairing down (A resumes polling on wake).
import { isNative, native } from "./bridge";

type Sentinel = { release(): Promise<void>; addEventListener(type: "release", fn: () => void): void };
type WakeLockApi = { request(type: "screen"): Promise<Sentinel> };
type Doc = { visibilityState: string; addEventListener(type: "visibilitychange", fn: () => void): void };

export type KeepAwakeEnv = {
  native: boolean;
  nativeKeepAwake: (on: boolean) => Promise<void>;
  wakeLock: WakeLockApi | null;
  document: Doc | null;
};

function browserEnv(): KeepAwakeEnv {
  const nav = typeof navigator === "undefined" ? null : (navigator as Navigator & { wakeLock?: WakeLockApi });
  return {
    native: isNative(),
    nativeKeepAwake: native.keepAwake,
    wakeLock: nav?.wakeLock ?? null,
    document: typeof document === "undefined" ? null : document,
  };
}

/** A keepAwake(on) function bound to an environment (tests pass a fake one). */
export function createKeepAwake(getEnv: () => KeepAwakeEnv = browserEnv): (on: boolean) => Promise<void> {
  let wanted = false;
  let sentinel: Sentinel | null = null;
  let pending: Promise<void> | null = null;
  let listening = false;

  async function acquire(env: KeepAwakeEnv) {
    if (!wanted || sentinel || pending || !env.wakeLock) return;
    if (env.document && env.document.visibilityState !== "visible") return;
    const api = env.wakeLock;
    pending = (async () => {
      try {
        const s = await api.request("screen");
        if (!wanted) {
          await s.release().catch(() => {});
          return;
        }
        sentinel = s;
        s.addEventListener("release", () => {
          if (sentinel === s) sentinel = null;
        });
      } catch {
        /* not allowed (no user activation, battery saver, …): ignore */
      } finally {
        pending = null;
      }
    })();
    await pending;
  }

  return async function keepAwake(on: boolean): Promise<void> {
    wanted = on;
    const env = getEnv();
    try {
      if (env.native) {
        await env.nativeKeepAwake(on);
        return;
      }
      if (!env.wakeLock) return;
      if (on) {
        if (!listening && env.document) {
          listening = true;
          const doc = env.document;
          doc.addEventListener("visibilitychange", () => {
            if (doc.visibilityState === "visible") void acquire(getEnv());
          });
        }
        await acquire(env);
      } else {
        await pending?.catch(() => {});
        const s = sentinel;
        sentinel = null;
        await s?.release().catch(() => {});
      }
    } catch {
      /* ignore */
    }
  };
}

/** The app's keepAwake (native call in the Android app, Screen Wake Lock on the web). */
export const keepAwake = createKeepAwake();
