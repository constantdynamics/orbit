"use client";
// Reminders in the browser. The Android app schedules its reminders natively
// (also while Orbit is closed); on the web they can only fire while a tab is
// open. They go through the service worker so they look like system
// notifications, and a tap opens the right screen (see public/sw.js).
import type { Reminder } from "@/domain/agenda";
import { isNative } from "@/native/bridge";
import { buildReminders } from "@/native/snapshot";
import { store } from "@/store/instance";

const ROUTE: Record<Reminder["kind"], string> = {
  prep: "/planning",
  start: "/vandaag",
  morning: "/vandaag",
  winddown: "/planning",
  task: "/taken",
  soon: "/vandaag",
};

const asset = (name: string) => `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/${name}`;

export const webNotifySupported = () => typeof window !== "undefined" && !isNative() && "Notification" in window;

export async function showWebNotification(title: string, opts: { body?: string; tag?: string; route?: string } = {}): Promise<boolean> {
  if (!webNotifySupported() || Notification.permission !== "granted") return false;
  const route = opts.route ?? "/vandaag";
  const options: NotificationOptions = { body: opts.body, tag: opts.tag, icon: asset("icon-192.png"), badge: asset("badge-96.png"), data: { route } };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      await reg.showNotification(title, options);
      return true;
    }
  } catch {
    /* fall back to a page notification */
  }
  try {
    const n = new Notification(title, options);
    n.onclick = () => {
      window.focus();
      window.dispatchEvent(new CustomEvent("orbit:navigate", { detail: route }));
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

type Planned = { at: number; sig: string; handle: ReturnType<typeof setTimeout> };
const planned = new Map<string, Planned>();
let started = false;
let debounce: ReturnType<typeof setTimeout> | null = null;

function fire(id: string, title: string, body: string, route: string) {
  planned.delete(id);
  void showWebNotification(title, { body, tag: id, route });
}

/** Recompute what should fire in the next 24 hours and (re)arm the timeouts. */
export function refreshWebReminders() {
  if (!webNotifySupported()) return;
  const db = store.getState().db;
  const s = db.meta.settings;
  const now = Date.now();
  const wanted = new Map<string, { at: number; title: string; body: string; route: string }>();
  if (Notification.permission === "granted" && s.notify.enabled) {
    for (const r of buildReminders(db, now)) {
      if (r.atMs - now > 24 * 3_600_000) break; // sorted by time
      wanted.set(r.id, { at: r.atMs, title: r.title, body: r.body, route: ROUTE[r.kind] });
    }
    const t = db.meta.timer.timer;
    if (t && t.status === "running" && s.notify.timer && t.endsMs > now - 2_000) {
      wanted.set(`timer:${t.sessionId}`, { at: t.endsMs, title: "Focus klaar", body: `${t.label} · ${t.durationMin} min`, route: "/vandaag" });
    }
  }
  for (const [id, p] of planned) {
    const w = wanted.get(id);
    if (w && `${w.at}|${w.title}|${w.body}` === p.sig) continue;
    clearTimeout(p.handle);
    planned.delete(id);
    // A focus timer that just ran out is cleared by the watchdog before (or
    // just after) its timeout: still tell the user it finished.
    if (!w && id.startsWith("timer:") && p.at <= now + 2_000 && s.notify.timer) fire(id, "Focus klaar", "Tijd voor een pauze.", "/vandaag");
  }
  for (const [id, w] of wanted) {
    if (planned.has(id)) continue;
    const handle = setTimeout(() => fire(id, w.title, w.body, w.route), Math.max(0, w.at - Date.now()));
    planned.set(id, { at: w.at, sig: `${w.at}|${w.title}|${w.body}`, handle });
  }
}

export function startWebReminders() {
  if (started || !webNotifySupported()) return;
  started = true;
  let lastDb = store.getState().db;
  store.subscribe(() => {
    const db = store.getState().db;
    if (db === lastDb) return;
    lastDb = db;
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(refreshWebReminders, 400);
  });
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && refreshWebReminders());
  setInterval(refreshWebReminders, 15 * 60_000);
  refreshWebReminders();
}
