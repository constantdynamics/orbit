"use client";
// Client boot: load (or migrate) local data, then wire persistence, cloud
// sync, the Android bridge and the timer watchdog onto the store. Idempotent.
import { dateKey } from "@/domain/dates";
import { isNative, native, type NativeAction } from "@/native/bridge";
import { buildSnapshot } from "@/native/snapshot";
import { loadCreds } from "@/sync/creds";
import { createSync, type SyncEngine } from "@/sync/engine";
import { runSelfTest, type SelfTestResult } from "@/sync/selftest";
import { createTransport } from "@/sync/transport";
import { actions } from "./actions";
import { loadDevice, saveDevice } from "./device";
import { store } from "./instance";
import { createLocalWriter, KEYS, loadLocal, normalizeDb, write } from "./persist";
import type { OutboxKey } from "./store";

declare global {
  interface Window {
    /** The sync KAT for this runtime (src/sync/selftest.ts); no UI, no data, no network. */
    orbitSelfTest?: () => Promise<SelfTestResult>;
  }
}

let booted = false;
let sync: SyncEngine | null = null;

/** The sync engine (null before boot, and during server rendering). */
export const getSync = (): SyncEngine | null => sync;

export async function boot(): Promise<void> {
  if (booted || typeof window === "undefined") return;
  booted = true;

  window.orbitSelfTest = runSelfTest;

  // Paired (or a damaged pairing record): housekeep keeps content-free tombstones so they can sync (§5.9).
  const paired = loadCreds(localStorage) !== null;
  let local = loadLocal({ paired });
  // The Android shell keeps a mirror of the db; use it if the WebView storage was cleared.
  if (local.fresh && isNative()) {
    const json = await native.loadState();
    if (json) {
      try {
        const parsed = JSON.parse(json) as { db?: unknown };
        if (parsed?.db) local = { ...local, db: normalizeDb(parsed.db as never), fresh: false };
      } catch {
        /* ignore */
      }
    }
  }
  const outbox = local.outbox;
  const writer = createLocalWriter(isNative() ? (json) => void native.saveState(json) : undefined);
  const persistOutbox = () => write(KEYS.outbox, [...outbox]);

  // Device-local settings (onboarded, notify.enabled) never travel and never stamp the synced doc (§5.5).
  const device = loadDevice(localStorage, KEYS.device, local.db.meta.settings);
  store.onDevice((d) => saveDevice(localStorage, KEYS.device, d));
  store.hydrate(local.db, { migration: local.migration, device });
  if (local.pruned) writer.schedule(local.db, outbox);

  sync = createSync({
    store,
    outbox,
    persistOutbox,
    storage: localStorage,
    transport: createTransport(),
    env: { window, document, online: () => navigator.onLine },
  });

  store.onCommit((keys: OutboxKey[], _prev, next) => {
    keys.forEach((k) => outbox.add(k));
    writer.schedule(next.db, outbox);
    sync?.schedulePush();
  });

  // Remote merges must be persisted too (they don't go through onCommit).
  let lastDb = store.getState().db;
  store.subscribe(() => {
    const db = store.getState().db;
    if (db !== lastDb) {
      lastDb = db;
      writer.schedule(db, outbox);
      scheduleNativeSync();
    }
  });

  sync.start();
  startTimerWatchdog();
  if (isNative()) await startNative();
}

// ---- Timer watchdog: finish a timer whose time ran out (also after the app slept). ----
function startTimerWatchdog() {
  const check = () => {
    const t = store.getState().db.meta.timer.timer;
    if (t && t.status === "running" && t.endsMs <= Date.now()) actions.stopTimer(true);
  };
  setInterval(check, 1000);
  document.addEventListener("visibilitychange", check);
  check();
}

// ---- Android -------------------------------------------------------------

let nativeTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleNativeSync(delay = 600) {
  if (!isNative()) return;
  if (nativeTimer) clearTimeout(nativeTimer);
  nativeTimer = setTimeout(() => {
    nativeTimer = null;
    void native.sync(buildSnapshot(store.getState().db, Date.now()));
  }, delay);
}

export function applyNativeAction(a: NativeAction) {
  switch (a.type) {
    case "quickAdd":
      actions.quickAdd(a.text, { listId: a.listId });
      break;
    case "prepDone": {
      const done = store.getState().db.prepChecks[a.occurrenceKey]?.done ?? [];
      if (!done.includes(a.stepId)) actions.togglePrep(a.occurrenceKey, a.stepId);
      break;
    }
    case "taskDone": {
      const task = store.getState().db.tasks[a.taskId];
      if (task && !task.doneAt) actions.toggleTask(a.taskId);
      break;
    }
    case "timer":
      actions.adoptTimer(a.timer, a.ended);
      break;
    case "open":
      if (a.route) window.dispatchEvent(new CustomEvent("orbit:navigate", { detail: a.route }));
      break;
  }
}

async function drain() {
  const list = await native.drainActions();
  list.sort((x, y) => x.at - y.at).forEach(applyNativeAction);
}

async function startNative() {
  native.onAction((a) => applyNativeAction(a));
  await drain();
  scheduleNativeSync(0);
  const { App } = await import("@capacitor/app");
  void App.addListener("appStateChange", ({ isActive }) => {
    if (isActive) {
      void drain();
      void sync?.syncNow();
    } else {
      scheduleNativeSync(0);
    }
  });
  // Keep widgets fresh while the app is open (day rollover, passing time).
  let lastDay = dateKey(new Date());
  setInterval(() => {
    const d = dateKey(new Date());
    if (d !== lastDay) lastDay = d;
    scheduleNativeSync(0);
  }, 5 * 60_000);
}
