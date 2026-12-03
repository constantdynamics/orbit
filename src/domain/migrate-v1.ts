// One-way, lossless-where-it-matters migration from the v1 localStorage blob
// ("orbit:state:v1") to v2 collections. The v1 blob itself is never modified
// or deleted, so v1 keeps working if someone rolls back.
//   • tasks (incl. subtasks → checklist), week planner blocks → routine
//     moments, planned activities (+ prep steps) → routine moments, timer
//     sessions → sessions, theme colours → own palette.
//   • Gewoontes, uitdagingen, boss battles and history are dropped (removed in v2).
//   • Example data ("DEMO: …") is skipped.
import { addDays, dateKey, fromMin, isHHMM, toMin, todayKey, weekdayOf } from "./dates";
import { normalizeName } from "./parse";
import { nextDue } from "./tasks";
import { CATEGORY_IDS, defaultCategories, emptyCollections, LIST_IDS, normalizeSettings } from "./seed";
import type {
  Category, Collections, ID, Moment, Priority, Recurrence, Session, Task, Weekday,
} from "./types";

export type MigrationReport = {
  tasks: number;
  moments: number;
  categories: number;
  sessions: number;
  skippedDemo: number;
  droppedHabits: number;
  /** Completed recurring tasks that reopen on their next date. */
  reopened: number;
};

type V1Task = {
  id?: string;
  title?: string;
  description?: string;
  priority?: "high" | "medium" | "low";
  completed?: boolean;
  deadline?: string | null;
  timeslot?: string | null;
  recurring?: "none" | "daily" | "weekly" | "monthly";
  subtasks?: V1Task[];
  order_index?: number;
  created_at?: string;
  estimatedMinutes?: number | null;
};
type V1Block = {
  id?: string;
  day?: number;
  start?: string;
  end?: string;
  title?: string;
  categoryId?: string;
  icon?: string;
  color?: string | null;
  allDay?: boolean;
  recurring?: boolean;
  demo?: boolean;
};
type V1Category = { id?: string; name?: string; color?: string; icon?: string };
type V1Activity = {
  id?: string;
  activity?: string;
  customName?: string;
  dayIndex?: number;
  startTime?: string;
  durationMinutes?: number;
  prepSteps?: { id?: string; label?: string; offsetMinutes?: number }[];
  notes?: string;
};
type V1State = {
  tasks?: V1Task[];
  habits?: unknown[];
  weekPlan?: { activities?: V1Activity[] } | null;
  weekPlanner?: { blocks?: V1Block[]; categories?: V1Category[] };
  timerSessions?: { id?: string; minutes?: number; taskId?: string | null; label?: string | null; mode?: string; completedAt?: string }[];
  settings?: {
    notificationsEnabled?: boolean;
    theme?: { accent?: string; accent2?: string; customAccent?: string; customAccent2?: string };
  };
};

const EMOJI_ICON: Record<string, string> = {
  "🏠": "house", "🏢": "briefcase", "💼": "briefcase", "🏋️": "barbell", "🏋": "barbell", "💪": "barbell",
  "🏃": "person-simple-run", "🧸": "baby", "🥪": "fork-knife", "🍽️": "fork-knife", "🍽": "fork-knife",
  "🚗": "car", "✨": "sparkle", "📚": "books", "📖": "book-open", "🧘": "person-simple-tai-chi",
  "🏊": "swimming-pool", "🚴": "bicycle", "⚽": "soccer-ball", "🎾": "tennis-ball", "🚶": "person-simple-walk",
  "👯": "users-three", "🎯": "target", "☕": "coffee", "🛒": "shopping-cart", "🦷": "tooth", "🩺": "stethoscope",
  "💊": "pill", "🎵": "music-notes", "🎮": "game-controller", "🎨": "paint-brush", "📷": "camera", "✈️": "airplane",
  "🚆": "train", "🚌": "bus", "🧹": "broom", "🛏️": "bed", "🛏": "bed", "😴": "moon", "🌙": "moon", "☀️": "sun",
  "📧": "envelope-simple", "📞": "phone-call", "💻": "laptop", "🎓": "graduation-cap", "🐶": "dog", "🐱": "cat",
  "🌱": "plant", "❤️": "heart", "🎁": "gift", "🎂": "cake", "💰": "money", "🧾": "receipt", "👕": "t-shirt",
};

const ACTIVITY: Record<string, { title: string; icon: string; category: string }> = {
  hardlopen: { title: "Hardlopen", icon: "person-simple-run", category: CATEGORY_IDS.sport },
  gym: { title: "Sportschool", icon: "barbell", category: CATEGORY_IDS.sport },
  zwemmen: { title: "Zwemmen", icon: "swimming-pool", category: CATEGORY_IDS.sport },
  fietsen: { title: "Fietsen", icon: "bicycle", category: CATEGORY_IDS.sport },
  yoga: { title: "Yoga", icon: "person-simple-tai-chi", category: CATEGORY_IDS.sport },
  voetbal: { title: "Voetbal", icon: "soccer-ball", category: CATEGORY_IDS.sport },
  tennis: { title: "Tennis", icon: "tennis-ball", category: CATEGORY_IDS.sport },
  wandelen: { title: "Wandelen", icon: "person-simple-walk", category: CATEGORY_IDS.sport },
  groepsles: { title: "Groepsles", icon: "users-three", category: CATEGORY_IDS.sport },
  anders: { title: "Activiteit", icon: "star", category: CATEGORY_IDS.prive },
};

const isDemo = (title: unknown) => typeof title === "string" && /^\s*demo\s*:/i.test(title);
const clean = (s: unknown, max = 200) => (typeof s === "string" ? s.trim().slice(0, max) : "");
const hex = (s: unknown) => (typeof s === "string" && /^#[0-9a-fA-F]{6}$/.test(s) ? s.toUpperCase() : null);

function iconFor(emoji: unknown): string | null {
  if (typeof emoji !== "string" || !emoji) return null;
  return EMOJI_ICON[emoji] ?? EMOJI_ICON[emoji.replace(/️/g, "")] ?? null;
}

function localDate(iso: unknown): string | null {
  if (typeof iso !== "string" || !iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : dateKey(d);
}

/** Returns null when `raw` does not look like a v1 state blob. */
export function migrateV1(raw: unknown, now: Date = new Date()): { collections: Collections; report: MigrationReport } | null {
  if (!raw || typeof raw !== "object") return null;
  const v1 = raw as V1State;
  if (!Array.isArray(v1.tasks) && !v1.weekPlanner && !v1.weekPlan) return null;

  const nowIso = now.toISOString();
  const today = todayKey(now);
  const c = emptyCollections();
  const report: MigrationReport = { tasks: 0, moments: 0, categories: 0, sessions: 0, skippedDemo: 0, droppedHabits: Array.isArray(v1.habits) ? v1.habits.length : 0, reopened: 0 };
  const stamp = (id: string, created?: string) => ({ id, createdAt: localDate(created) ? new Date(created!).toISOString() : nowIso, updatedAt: nowIso, deletedAt: null });

  // ---- Tasks ----
  let order = 1;
  for (const t of v1.tasks ?? []) {
    if (!t || typeof t !== "object") continue;
    if (isDemo(t.title)) {
      report.skippedDemo++;
      continue;
    }
    const title = clean(t.title);
    if (!title) continue;
    const due = localDate(t.deadline);
    const priority: Priority | null = t.priority === "high" ? 1 : t.priority === "low" ? 3 : t.priority === "medium" ? 2 : null;
    let recurrence: Recurrence | null = null;
    if (t.recurring === "daily") recurrence = { freq: "daily", interval: 1 };
    if (t.recurring === "weekly") recurrence = { freq: "weekly", interval: 1, byWeekday: due ? [weekdayOf(due)] : [] };
    if (t.recurring === "monthly") recurrence = { freq: "monthly", interval: 1 };
    const id = `v1-${clean(t.id, 80) || `task-${order}`}`;
    const task: Task = {
      ...stamp(id, t.created_at),
      title,
      notes: clean(t.description, 4000),
      listId: null,
      priority,
      due,
      dueTime: isHHMM(t.timeslot) ? t.timeslot : null,
      estimateMin: typeof t.estimatedMinutes === "number" && t.estimatedMinutes > 0 ? Math.round(t.estimatedMinutes) : null,
      energy: null,
      recurrence,
      checklist: (t.subtasks ?? [])
        .filter((s) => s && clean(s.title) && !isDemo(s.title))
        .map((s, i) => ({ id: `${id}-c${i}`, title: clean(s.title), done: !!s.completed })),
      // v1 recurrence was cosmetic: a ticked recurring task simply stayed ticked.
      // In v2 it reopens on its next date instead of disappearing.
      doneAt: t.completed && !recurrence ? (localDate(t.created_at) ? new Date(t.created_at!).toISOString() : nowIso) : null,
      order: typeof t.order_index === "number" ? t.order_index + 1 : order,
    };
    if (t.completed && recurrence) {
      task.due = nextDue(recurrence, due, today);
      task.checklist = task.checklist.map((x) => ({ ...x, done: false }));
      report.reopened++;
    }
    c.tasks[id] = task;
    order++;
    report.tasks++;
  }

  // ---- Categories (week planner) ----
  const catMap = new Map<string, ID>(); // v1 id → v2 id
  const defaults = defaultCategories();
  const byName = new Map(Object.values(defaults).map((d) => [normalizeName(d.name), d.id]));
  byName.set("persoonlijk", CATEGORY_IDS.prive);
  let catOrder = 10;
  for (const vc of v1.weekPlanner?.categories ?? []) {
    if (!vc?.id || !clean(vc.name)) continue;
    const known = byName.get(normalizeName(vc.name!));
    if (known) {
      catMap.set(vc.id, known);
      continue;
    }
    const id = `v1-${vc.id}`;
    const cat: Category = {
      ...stamp(id),
      name: clean(vc.name, 60),
      color: hex(vc.color) ?? "#7AA2FF",
      icon: iconFor(vc.icon) ?? "tag",
      order: catOrder++,
    };
    c.categories[id] = cat;
    catMap.set(vc.id, id);
    report.categories++;
  }

  // ---- Week planner blocks → routines ----
  const thisMonday = addDays(today, -weekdayOf(today));
  for (const b of v1.weekPlanner?.blocks ?? []) {
    if (!b || typeof b !== "object") continue;
    if (isDemo(b.title)) {
      report.skippedDemo++;
      continue;
    }
    const title = clean(b.title, 120);
    const day = typeof b.day === "number" && b.day >= 0 && b.day <= 6 ? (b.day as Weekday) : null;
    if (!title || day === null) continue;
    const start = isHHMM(b.start) ? b.start : "09:00";
    const end = isHHMM(b.end) ? b.end : fromMin(toMin(start) + 60);
    const id = `v1-${clean(b.id, 80) || `block-${report.moments}`}`;
    const base = {
      ...stamp(id),
      title,
      categoryId: (b.categoryId && catMap.get(b.categoryId)) ?? null,
      icon: iconFor(b.icon),
      color: hex(b.color),
      start,
      end,
      allDay: !!b.allDay,
      notes: "",
      prep: [],
      remindAtStart: false,
    };
    const m: Moment =
      b.recurring === false
        ? { ...base, kind: "once", date: addDays(thisMonday, day) < today ? addDays(thisMonday, day + 7) : addDays(thisMonday, day) }
        : { ...base, kind: "routine", weekdays: [day], from: null, until: null };
    c.moments[id] = m;
    report.moments++;
  }

  // ---- Planned activities (v1 "Planning") → routines with prep ----
  for (const a of v1.weekPlan?.activities ?? []) {
    if (!a || typeof a !== "object") continue;
    const kind = ACTIVITY[a.activity ?? ""] ?? ACTIVITY.anders;
    const title = a.activity === "anders" ? clean(a.customName, 120) || kind.title : kind.title;
    if (isDemo(title)) {
      report.skippedDemo++;
      continue;
    }
    const day = typeof a.dayIndex === "number" && a.dayIndex >= 0 && a.dayIndex <= 6 ? (a.dayIndex as Weekday) : null;
    if (day === null) continue;
    const start = isHHMM(a.startTime) ? a.startTime : "18:00";
    const dur = typeof a.durationMinutes === "number" && a.durationMinutes > 0 ? a.durationMinutes : 60;
    const id = `v1-${clean(a.id, 80) || `act-${report.moments}`}`;
    c.moments[id] = {
      ...stamp(id),
      kind: "routine",
      title,
      categoryId: kind.category,
      icon: kind.icon,
      color: null,
      start,
      end: fromMin(toMin(start) + dur),
      allDay: false,
      notes: clean(a.notes, 4000),
      prep: (a.prepSteps ?? [])
        .filter((p) => p && clean(p.label))
        .map((p, i) => ({ id: clean(p.id, 80) || `p${i}`, title: clean(p.label, 120), offsetMin: Math.max(0, Math.round(p.offsetMinutes ?? 0)), remind: true })),
      remindAtStart: true,
      weekdays: [day],
      from: null,
      until: null,
    };
    report.moments++;
  }

  // ---- Timer sessions ----
  for (const s of (v1.timerSessions ?? []).slice(-500)) {
    if (!s?.completedAt || typeof s.minutes !== "number") continue;
    const end = new Date(s.completedAt);
    if (Number.isNaN(end.getTime())) continue;
    const id = `v1-${clean(s.id, 80) || `s-${report.sessions}`}`;
    const session: Session = {
      ...stamp(id, s.completedAt),
      label: clean(s.label, 120) || (s.mode === "break" ? "Pauze" : "Focus"),
      taskId: s.taskId && c.tasks[`v1-${s.taskId}`] ? `v1-${s.taskId}` : null,
      startedAt: new Date(end.getTime() - s.minutes * 60_000).toISOString(),
      endedAt: end.toISOString(),
      minutes: Math.round(s.minutes),
      completed: true,
    };
    c.sessions[id] = session;
    report.sessions++;
  }

  // ---- Settings ----
  const theme = v1.settings?.theme;
  const a = hex(theme?.customAccent) ?? hex(theme?.accent);
  const b = hex(theme?.customAccent2) ?? hex(theme?.accent2);
  const customised = (a && a !== "#6C63FF") || (b && b !== "#FF6584");
  const settings = normalizeSettings({
    ...c.meta.settings,
    theme: { ...c.meta.settings.theme, ...(customised && a && b ? { palette: "custom", custom: [a, b] as [string, string] } : {}) },
    notify: { ...c.meta.settings.notify, enabled: !!v1.settings?.notificationsEnabled },
  });
  c.meta.settings = { ...c.meta.settings, ...settings, updatedAt: nowIso };

  // Lists stay the defaults; nothing in v1 maps onto them.
  void LIST_IDS;
  return { collections: c, report };
}
