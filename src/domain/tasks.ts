// Tasks: smart-list classification, ordering and recurrence. Pure.
import { addDays, addMonths, diffDays, toMin, weekdayOf } from "./dates";
import type { DateKey, ID, Recurrence, SmartListId, Task, TaskList, Weekday } from "./types";

export const isLive = <T extends { deletedAt: string | null }>(d: T | undefined): d is T => !!d && !d.deletedAt;
export const isOpen = (t: Task) => !t.deletedAt && !t.doneAt;

/** Every open task is in exactly one smart list, by date. */
export function smartListOf(t: Pick<Task, "due">, today: DateKey): SmartListId {
  if (!t.due) return "ooit";
  return t.due <= today ? "vandaag" : "binnenkort";
}

export function isOverdue(t: Task, today: DateKey): boolean {
  return !!t.due && t.due < today && !t.doneAt;
}

/** Ordering inside smart lists: by date → timed (by time) → priority → manual order. */
export function compareTasks(a: Task, b: Task): number {
  const ad = a.due ?? "9999-99-99";
  const bd = b.due ?? "9999-99-99";
  if (ad !== bd) return ad < bd ? -1 : 1;
  if (!!a.dueTime !== !!b.dueTime) return a.dueTime ? -1 : 1;
  if (a.dueTime && b.dueTime && a.dueTime !== b.dueTime) return toMin(a.dueTime) - toMin(b.dueTime);
  const ap = a.priority ?? 2.5;
  const bp = b.priority ?? 2.5;
  if (ap !== bp) return ap - bp;
  return a.order - b.order || a.createdAt.localeCompare(b.createdAt);
}

export type TaskGroup = { id: string; label: string; tasks: Task[] };

/** Open tasks of a smart list, grouped for display. Binnenkort groups carry the DateKey as label. */
export function smartList(tasks: Record<ID, Task>, id: SmartListId, today: DateKey): TaskGroup[] {
  const open = Object.values(tasks).filter((t) => isOpen(t) && smartListOf(t, today) === id).sort(compareTasks);
  if (id === "vandaag") {
    const late = open.filter((t) => t.due! < today);
    const now = open.filter((t) => t.due === today);
    return [
      ...(late.length ? [{ id: "late", label: "Te laat", tasks: late }] : []),
      { id: "today", label: "Vandaag", tasks: now },
    ];
  }
  if (id === "binnenkort") {
    const byDay = new Map<DateKey, Task[]>();
    for (const t of open) byDay.set(t.due!, [...(byDay.get(t.due!) ?? []), t]);
    return [...byDay.entries()].map(([day, list]) => ({ id: day, label: day, tasks: list }));
  }
  return [{ id: "ooit", label: "Ooit", tasks: open.sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt)) }];
}

export function listTasks(tasks: Record<ID, Task>, listId: ID): Task[] {
  return Object.values(tasks)
    .filter((t) => isOpen(t) && t.listId === listId)
    .sort((a, b) => a.order - b.order || compareTasks(a, b));
}

/** Tasks completed on `day` (for the "Gedaan" section). */
export function doneOn(tasks: Record<ID, Task>, day: DateKey, dateOfIso: (iso: string) => DateKey): Task[] {
  return Object.values(tasks)
    .filter((t) => !t.deletedAt && t.doneAt && dateOfIso(t.doneAt) === day)
    .sort((a, b) => (b.doneAt! > a.doneAt! ? 1 : -1));
}

export function smartCounts(tasks: Record<ID, Task>, today: DateKey): Record<SmartListId, number> {
  const c: Record<SmartListId, number> = { vandaag: 0, binnenkort: 0, ooit: 0 };
  for (const t of Object.values(tasks)) if (isOpen(t)) c[smartListOf(t, today)]++;
  return c;
}

export function listCounts(tasks: Record<ID, Task>, lists: Record<ID, TaskList>): Record<ID, number> {
  const c: Record<ID, number> = {};
  for (const l of Object.values(lists)) if (isLive(l)) c[l.id] = 0;
  for (const t of Object.values(tasks)) if (isOpen(t) && t.listId && t.listId in c) c[t.listId]++;
  return c;
}

export function nextOrder(tasks: Record<ID, Task>): number {
  let max = 0;
  for (const t of Object.values(tasks)) if (t.order > max) max = t.order;
  return max + 1;
}

// ---- Recurrence --------------------------------------------------------------

function stepOnce(r: Recurrence, from: DateKey): DateKey {
  const n = Math.max(1, Math.floor(r.interval || 1));
  switch (r.freq) {
    case "daily":
      return addDays(from, n);
    case "weekdays": {
      let d = addDays(from, 1);
      while (weekdayOf(d) > 4) d = addDays(d, 1);
      return d;
    }
    case "monthly":
      return addMonths(from, n);
    case "weekly": {
      const days = [...new Set(r.byWeekday ?? [])].sort((a, b) => a - b) as Weekday[];
      if (days.length === 0) return addDays(from, 7 * n);
      const wd = weekdayOf(from);
      const later = days.find((d) => d > wd);
      if (later !== undefined) return addDays(from, later - wd);
      // Wrap to the first weekday of the set, `n` weeks on.
      return addDays(from, 7 * n - wd + days[0]);
    }
  }
}

/** First occurrence on/after `from` (used when creating a recurring task). */
export function firstDue(r: Recurrence, from: DateKey): DateKey {
  if (r.freq === "weekdays") {
    let d = from;
    while (weekdayOf(d) > 4) d = addDays(d, 1);
    return d;
  }
  if (r.freq === "weekly" && r.byWeekday && r.byWeekday.length) {
    for (let i = 0; i < 7; i++) {
      const d = addDays(from, i);
      if (r.byWeekday.includes(weekdayOf(d))) return d;
    }
  }
  return from;
}

/** Next due date after completing a recurring task: strictly after both `due` and `today`. */
export function nextDue(r: Recurrence, due: DateKey | null, today: DateKey): DateKey {
  let d = due ?? today;
  let guard = 0;
  do {
    d = stepOnce(r, d);
    guard++;
  } while (d <= today && guard < 1000);
  return d;
}

export function recurrenceLabel(r: Recurrence | null): string | null {
  if (!r) return null;
  const n = Math.max(1, r.interval || 1);
  const names = ["ma", "di", "wo", "do", "vr", "za", "zo"];
  switch (r.freq) {
    case "daily":
      return n === 1 ? "elke dag" : `elke ${n} dagen`;
    case "weekdays":
      return "elke werkdag";
    case "monthly":
      return n === 1 ? "elke maand" : `elke ${n} maanden`;
    case "weekly": {
      const days = (r.byWeekday ?? []).slice().sort((a, b) => a - b).map((d) => names[d]).join(", ");
      const base = n === 1 ? "elke week" : n === 2 ? "om de week" : `elke ${n} weken`;
      return days ? `${base} op ${days}` : base;
    }
  }
}

/** Number of days a task is overdue (0 when not overdue). */
export function overdueDays(t: Task, today: DateKey): number {
  return t.due && t.due < today ? diffDays(today, t.due) : 0;
}
