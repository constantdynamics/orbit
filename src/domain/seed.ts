// Defaults for a fresh install. Default lists/categories use FIXED ids so two
// devices that both start fresh merge cleanly when paired (same id ⇒ one doc).
import { DEFAULT_FREE_DAYS, normalizeFreeDayPrefs } from "./freedays";
import { CATEGORY_COLORS, DEFAULT_PALETTE } from "./palette";
import type { Category, Collections, ISODateTime, Settings, SettingsDoc, TaskList, TimerDoc } from "./types";

export const SCHEMA_VERSION = 2;

/** The epoch used for seeded docs: any real edit (newer updatedAt) wins a merge. */
export const SEED_TIME: ISODateTime = "2000-01-01T00:00:00.000Z";

export const defaultSettings: Settings = {
  tabs: ["vandaag", "week", "planning", "taken"],
  sidePanel: "auto",
  // Own colours start as the default palette (Aurora) so switching to them changes nothing at first.
  theme: { base: "ruimte", palette: DEFAULT_PALETTE, custom: ["#4BE3B0", "#A78BFA"], textScale: 1 },
  wake: "07:00",
  sleep: "23:00",
  morningPlan: { enabled: true, time: "07:30" },
  focusMinutes: 25,
  breakMinutes: 10,
  winddown: { enabled: false, remind: false },
  notify: { enabled: false, prep: true, start: true, timer: true, morning: true },
  energy: null,
  // Feestdagen vrij by default; school holidays off for new installs.
  freeDays: { ...DEFAULT_FREE_DAYS, periods: [] },
  onboarded: false,
};

const meta = (id: string) => ({ id, createdAt: SEED_TIME, updatedAt: SEED_TIME, deletedAt: null });

export const LIST_IDS = { werk: "list-werk", prive: "list-prive", boodschappen: "list-boodschappen" } as const;
export const CATEGORY_IDS = {
  werk: "cat-werk",
  sport: "cat-sport",
  afspraak: "cat-afspraak",
  prive: "cat-prive",
  slaap: "cat-slaap",
} as const;

export function defaultLists(): Record<string, TaskList> {
  const lists: TaskList[] = [
    { ...meta(LIST_IDS.werk), name: "Werk", icon: "briefcase", color: CATEGORY_COLORS.werk, kind: "tasks", order: 1 },
    { ...meta(LIST_IDS.prive), name: "Privé", icon: "house", color: CATEGORY_COLORS.prive, kind: "tasks", order: 2 },
    { ...meta(LIST_IDS.boodschappen), name: "Boodschappen", icon: "shopping-cart", color: CATEGORY_COLORS.afspraak, kind: "shopping", order: 3 },
  ];
  return Object.fromEntries(lists.map((l) => [l.id, l]));
}

export function defaultCategories(): Record<string, Category> {
  const cats: Category[] = [
    { ...meta(CATEGORY_IDS.werk), name: "Werk", color: CATEGORY_COLORS.werk, icon: "briefcase", order: 1 },
    { ...meta(CATEGORY_IDS.sport), name: "Sport", color: CATEGORY_COLORS.sport, icon: "barbell", order: 2 },
    { ...meta(CATEGORY_IDS.afspraak), name: "Afspraak", color: CATEGORY_COLORS.afspraak, icon: "calendar-check", order: 3 },
    { ...meta(CATEGORY_IDS.prive), name: "Privé", color: CATEGORY_COLORS.prive, icon: "heart", order: 4 },
    { ...meta(CATEGORY_IDS.slaap), name: "Slaap", color: CATEGORY_COLORS.slaap, icon: "moon", order: 5 },
  ];
  return Object.fromEntries(cats.map((c) => [c.id, c]));
}

export function defaultSettingsDoc(): SettingsDoc {
  return { ...meta("settings"), ...structuredCloneSafe(defaultSettings) };
}

export function defaultTimerDoc(): TimerDoc {
  return { ...meta("timer"), timer: null };
}

export function emptyCollections(): Collections {
  return {
    tasks: {},
    lists: defaultLists(),
    categories: defaultCategories(),
    moments: {},
    exceptions: {},
    prepChecks: {},
    dayPlans: {},
    sessions: {},
    meta: { settings: defaultSettingsDoc(), timer: defaultTimerDoc() },
  };
}

/** Fill in settings fields added after a doc was written (forward-compatible reads). */
export function normalizeSettings(s: Partial<Settings> | undefined): Settings {
  const d = defaultSettings;
  const v = s ?? {};
  return {
    ...d,
    ...v,
    tabs: Array.isArray(v.tabs) && v.tabs.length ? v.tabs.filter((t) => t !== "meer") : d.tabs,
    theme: { ...d.theme, ...(v.theme ?? {}) },
    morningPlan: { ...d.morningPlan, ...(v.morningPlan ?? {}) },
    winddown: { ...d.winddown, ...(v.winddown ?? {}) },
    notify: { ...d.notify, ...(v.notify ?? {}) },
    freeDays: normalizeFreeDayPrefs(v.freeDays),
  };
}

function structuredCloneSafe<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}
