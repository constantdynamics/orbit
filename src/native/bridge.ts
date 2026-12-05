// Contract between the web app and the Android shell (plugin "OrbitNative",
// android/app/src/main/java/.../OrbitNativePlugin.java). On the web every
// call is a harmless no-op, so UI code can call these unconditionally.
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { Reminder } from "@/domain/agenda";
import type { NextKind } from "@/domain/next";
import type { TimerState } from "@/domain/types";

export type NativeItem = {
  id: string;
  kind: "moment" | "task" | "plan";
  title: string;
  /** "09:00" or "09:00–10:30"; null for untimed tasks. */
  time: string | null;
  startMs: number | null;
  endMs: number | null;
  icon: string | null;
  color: string | null;
  done: boolean;
  overdue: boolean;
  taskId: string | null;
  occurrenceKey: string | null;
};

export type NativeStep = {
  id: string;
  kind: NextKind;
  title: string;
  reason: string;
  icon: string;
  color: string | null;
  minutes: number | null;
  taskId: string | null;
  occurrenceKey: string | null;
  stepId: string | null;
};

export type NativeSnapshot = {
  v: 1;
  at: number;
  theme: {
    base: "ruimte" | "amoled";
    bg: string;
    surface: string;
    surface2: string;
    text: string;
    text2: string;
    text3: string;
    accent: string;
    accent2: string;
    onAccent: string;
  };
  date: string;
  dateLabel: string;
  today: NativeItem[];
  counts: { open: number; overdue: number; done: number; moments: number };
  /** "Wat nu?" precomputed per 15 minutes for the next 12 hours (widget picks the latest `from` ≤ now). */
  nextTimeline: { from: number; step: NativeStep | null }[];
  timer: TimerState | null;
  /** Epoch ms of the last JS-side timer change (native ignores older states). */
  timerAt: number;
  reminders: Reminder[];
  /** `color`: the list's own hex colour, null when it follows the palette accent (quick add then shows the icon). */
  lists: { id: string; name: string; icon: string; color: string | null; kind: "tasks" | "shopping" }[];
  focusMinutes: number;
  notify: { enabled: boolean; prep: boolean; start: boolean; timer: boolean; morning: boolean };
};

/** Things that happened outside the WebView (widgets, notifications, quick add). */
export type NativeAction =
  | { type: "quickAdd"; text: string; listId: string | null; at: number }
  | { type: "timer"; timer: TimerState | null; ended: { completed: boolean; focusedMin: number } | null; at: number }
  | { type: "prepDone"; occurrenceKey: string; stepId: string; at: number }
  | { type: "taskDone"; taskId: string; at: number }
  | { type: "open"; route: string; at: number };

export type Permissions = {
  notifications: "granted" | "denied" | "prompt";
  exactAlarms: boolean;
  batteryUnrestricted: boolean;
  canPinWidgets: boolean;
};

interface OrbitNativePlugin {
  sync(options: { snapshot: string }): Promise<void>;
  drainActions(): Promise<{ actions: string }>;
  saveState(options: { json: string }): Promise<void>;
  loadState(): Promise<{ json: string | null }>;
  permissions(): Promise<Permissions>;
  requestNotifications(): Promise<Permissions>;
  openSettings(options: { target: "battery" | "notifications" | "exactAlarms" | "app" }): Promise<void>;
  scanQr(): Promise<{ text: string | null }>;
  pinWidget(options: { kind: "today" | "next" | "add" }): Promise<{ ok: boolean }>;
  haptic(options: { kind: "tick" | "success" | "warning" }): Promise<void>;
  /** Speech to text (Android RecognizerIntent, Dutch). text = null when cancelled. */
  listen(options: { prompt: string }): Promise<{ text: string | null }>;
  /** Write text to a cache file and open the Android share sheet for it. */
  shareFile(options: { fileName: string; mimeType: string; text: string; title: string }): Promise<{ ok: boolean }>;
  /** Keep the screen on while a pairing code is shown (FLAG_KEEP_SCREEN_ON on the activity window). */
  keepAwake(options: { on: boolean }): Promise<void>;
  addListener(event: "action", fn: (e: { action: string }) => void): Promise<PluginListenerHandle>;
}

const Plugin = registerPlugin<OrbitNativePlugin>("OrbitNative");

export const isNative = () => typeof window !== "undefined" && Capacitor.isNativePlatform();

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  if (!isNative()) return fallback;
  try {
    return await fn();
  } catch (e) {
    console.warn("[OrbitNative]", e);
    return fallback;
  }
}

export const native = {
  sync: (snap: NativeSnapshot) => safe(() => Plugin.sync({ snapshot: JSON.stringify(snap) }), undefined),
  async drainActions(): Promise<NativeAction[]> {
    const res = await safe(() => Plugin.drainActions(), { actions: "[]" });
    try {
      const list = JSON.parse(res.actions) as NativeAction[];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  },
  saveState: (json: string) => safe(() => Plugin.saveState({ json }), undefined),
  loadState: async () => (await safe(() => Plugin.loadState(), { json: null })).json,
  permissions: () =>
    safe(() => Plugin.permissions(), { notifications: "prompt", exactAlarms: true, batteryUnrestricted: true, canPinWidgets: false } as Permissions),
  requestNotifications: () =>
    safe(() => Plugin.requestNotifications(), { notifications: "prompt", exactAlarms: true, batteryUnrestricted: true, canPinWidgets: false } as Permissions),
  openSettings: (target: "battery" | "notifications" | "exactAlarms" | "app") => safe(() => Plugin.openSettings({ target }), undefined),
  scanQr: async () => (await safe(() => Plugin.scanQr(), { text: null })).text,
  pinWidget: async (kind: "today" | "next" | "add") => (await safe(() => Plugin.pinWidget({ kind }), { ok: false })).ok,
  haptic: (kind: "tick" | "success" | "warning" = "tick") => {
    if (isNative()) void safe(() => Plugin.haptic({ kind }), undefined);
    else if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      try {
        navigator.vibrate(kind === "tick" ? 8 : kind === "success" ? [10, 40, 18] : 30);
      } catch {
        /* ignore */
      }
    }
  },
  listen: async (prompt: string) => (await safe(() => Plugin.listen({ prompt }), { text: null })).text,
  shareFile: async (o: { fileName: string; mimeType: string; text: string; title: string }) =>
    (await safe(() => Plugin.shareFile(o), { ok: false })).ok,
  /** Screen on/off while a pairing code is shown; an older APK without the method just logs a warning. */
  keepAwake: (on: boolean) => safe(() => Plugin.keepAwake({ on }), undefined),
  onAction(fn: (a: NativeAction) => void): () => void {
    if (!isNative()) return () => {};
    let handle: PluginListenerHandle | null = null;
    void Plugin.addListener("action", (e) => {
      try {
        fn(JSON.parse(e.action) as NativeAction);
      } catch {
        /* ignore malformed */
      }
    }).then((h) => (handle = h));
    return () => void handle?.remove();
  },
};
