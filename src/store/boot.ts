"use client";
// Client boot: load (or migrate) local data, then wire persistence, cloud
// sync, the Android bridge and the timer watchdog onto the store. Idempotent.
import { dateKey } from "@/domain/dates";
import { isNative, native, type NativeAction } from "@/native/bridge";
import { buildSnapshot } from "@/native/snapshot";
import { createSync, type SyncEngine } from "@/sync/engine";
import { actions } from "./actions";
import { store } from "./instance";
import { createLocalWriter, KEYS, loadLocal, normalizeDb, write } from "./persist";
import type { OutboxKey } from "./store";

let booted = false;
let sync: SyncEngine | null = null;

export const getSync = () => sync;

export async function boot(): Promise<void> {
  if (booted || typeof window === "undefined") return;
  booted = true;

  let local = loadLocal();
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

  store.hydrate(local.db, { migration: local.migration });

  sync = createSync(store, outbox, persistOutbox);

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
