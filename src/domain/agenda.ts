// Agenda: expands routine + one-off moments (with per-week exceptions) into
// concrete occurrences, and derives prep schedules, reminders, conflicts and
// free time from them. Pure functions — no clock reads, no I/O.
import { addDays, at, atMin, daysBetween, diffDays, toMin, weekdayOf } from "./dates";
import { freeDaysBetween } from "./freedays";
import type {
  Category, DateKey, FreeDayPrefs, ID, Moment, MomentException, Occurrence, PrepCheck, PrepStep,
} from "./types";

export const DEFAULT_MOMENT_COLOR = "#7AA2FF";

/**
 * Icon value meaning "Geen icoon": the occurrence gets icon null and renderers
 * show no icon (no fallback to the category icon). A moment with icon null
 * still falls back to its category icon.
 */
export const NO_ICON = "none";

export type AgendaSource = {
  moments: Record<ID, Moment>;
  exceptions: Record<ID, MomentException>;
  categories: Record<ID, Category>;
  prepChecks: Record<ID, PrepCheck>;
  /**
   * Optional: passing the whole Collections object fills this. With
   * settings.freeDays, routine occurrences on a free day are skipped.
   */
  meta?: { settings?: { freeDays?: FreeDayPrefs } };
};

export const occurrenceKey = (momentId: ID, originalDate: DateKey) => `${momentId}@${originalDate}`;

export function parseOccurrenceKey(key: string): { momentId: ID; date: DateKey } | null {
  const i = key.lastIndexOf("@");
  if (i <= 0) return null;
  return { momentId: key.slice(0, i), date: key.slice(i + 1) };
}

/** How far an exception may move an occurrence and still be found from the original week. */
const MOVE_WINDOW_DAYS = 14;

function exceptionIndex(exceptions: Record<ID, MomentException>): Map<string, MomentException> {
  const map = new Map<string, MomentException>();
  for (const ex of Object.values(exceptions)) {
    if (ex.deletedAt) continue;
    const key = occurrenceKey(ex.momentId, ex.date);
    const prev = map.get(key);
    // Two devices may have written an exception for the same occurrence: newest wins.
    if (!prev || prev.updatedAt < ex.updatedAt) map.set(key, ex);
  }
  return map;
}

function routineOccursOn(m: Extract<Moment, { kind: "routine" }>, d: DateKey): boolean {
  if (!m.weekdays.includes(weekdayOf(d))) return false;
  if (m.from && d < m.from) return false;
  if (m.until && d > m.until) return false;
  return true;
}

function buildOccurrence(
  m: Moment,
  originalDate: DateKey,
  ex: MomentException | undefined,
  src: AgendaSource,
): Occurrence | null {
  if (ex?.skip) return null;
  const change = ex?.change ?? null;
  const date = change?.date ?? originalDate;
  const start = change?.start ?? m.start;
  const end = change?.end ?? m.end;
  const key = occurrenceKey(m.id, originalDate);
  const cat = m.categoryId ? src.categories[m.categoryId] : undefined;
  const color = m.color ?? (cat && !cat.deletedAt ? cat.color : null) ?? DEFAULT_MOMENT_COLOR;

  let startMs: number;
  let endMs: number;
  if (m.allDay) {
    startMs = atMin(date, 0);
    endMs = atMin(addDays(date, 1), 0);
  } else {
    startMs = at(date, start);
    const endMin = toMin(end) <= toMin(start) ? toMin(end) + 1440 : toMin(end);
    endMs = atMin(date, endMin);
  }
  const check = src.prepChecks[key];
  return {
    key,
    momentId: m.id,
    kind: m.kind,
    date,
    originalDate,
    title: change?.title ?? m.title,
    icon: m.icon === NO_ICON ? null : m.icon ?? (cat && !cat.deletedAt ? cat.icon : null),
    color,
    categoryId: m.categoryId,
    allDay: m.allDay,
    start,
    end,
    startMs,
    endMs,
    notes: change?.notes ?? m.notes,
    prep: m.prep,
    prepDone: check && !check.deletedAt ? check.done : [],
    remindAtStart: m.remindAtStart,
    changed: !!change,
  };
}

/**
 * All occurrences whose (final) date lies in [from, to] inclusive, sorted by
 * start (all-day first). Exceptions may move an occurrence into or out of the range.
 * On a free day (src.meta.settings.freeDays) routine occurrences are skipped,
 * unless an exception with a change re-planned that occurrence; one-off moments stay.
 */
export function occurrencesBetween(src: AgendaSource, from: DateKey, to: DateKey): Occurrence[] {
  const exIdx = exceptionIndex(src.exceptions);
  const out: Occurrence[] = [];
  const scanFrom = addDays(from, -MOVE_WINDOW_DAYS);
  const scanTo = addDays(to, MOVE_WINDOW_DAYS);
  const scanDays = daysBetween(scanFrom, scanTo);
  const prefs = src.meta?.settings?.freeDays;
  let free: Record<DateKey, unknown> | null = null;
  const isFree = (d: DateKey) => {
    if (!prefs) return false;
    free ??= freeDaysBetween(scanFrom, scanTo, prefs);
    return d in free;
  };

  for (const m of Object.values(src.moments)) {
    if (m.deletedAt) continue;
    if (m.kind === "once") {
      const occ = buildOccurrence(m, m.date, undefined, src);
      if (occ && occ.date >= from && occ.date <= to) out.push(occ);
      continue;
    }
    if (m.weekdays.length === 0) continue;
    for (const d of scanDays) {
      if (!routineOccursOn(m, d)) continue;
      const ex = exIdx.get(occurrenceKey(m.id, d));
      // Without an exception only dates inside the range can land inside it.
      if (!ex && (d < from || d > to)) continue;
      // Free day: the fixed week is off, unless the user re-planned this occurrence.
      if (!ex?.change && isFree(d)) continue;
      const occ = buildOccurrence(m, d, ex, src);
      if (occ && occ.date >= from && occ.date <= to) out.push(occ);
    }
  }
  return out.sort(compareOccurrences);
}

export function occurrencesOn(src: AgendaSource, day: DateKey): Occurrence[] {
  return occurrencesBetween(src, day, day);
}

export function compareOccurrences(a: Occurrence, b: Occurrence): number {
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
  return a.startMs - b.startMs || a.endMs - b.endMs || a.title.localeCompare(b.title, "nl");
}

/** Find one occurrence by key (looks around its original date). */
export function findOccurrence(src: AgendaSource, key: string): Occurrence | null {
  const p = parseOccurrenceKey(key);
  if (!p) return null;
  const list = occurrencesBetween(src, addDays(p.date, -MOVE_WINDOW_DAYS), addDays(p.date, MOVE_WINDOW_DAYS));
  return list.find((o) => o.key === key) ?? null;
}

// ---- Prep ------------------------------------------------------------------

export type PrepEntry = {
  occurrence: Occurrence;
  step: PrepStep;
  /** Epoch ms when the step is due. */
  atMs: number;
  done: boolean;
};

export function prepEntries(occ: Occurrence): PrepEntry[] {
  return occ.prep
    .map((step) => ({
      occurrence: occ,
      step,
      atMs: occ.startMs - step.offsetMin * 60_000,
      done: occ.prepDone.includes(step.id),
    }))
    .sort((a, b) => a.atMs - b.atMs);
}

export function prepProgress(occ: Occurrence): { done: number; total: number } {
  const total = occ.prep.length;
  const done = occ.prep.filter((s) => occ.prepDone.includes(s.id)).length;
  return { done, total };
}

// ---- Reminders -------------------------------------------------------------

/** "soon": "Zo meteen" — `countdown.leadMin` before a timed task or an appointment with a start reminder. */
export type ReminderKind = "prep" | "start" | "morning" | "winddown" | "task" | "soon";
export type Reminder = {
  /** Stable id: re-scheduling the same reminder replaces it. */
  id: string;
  kind: ReminderKind;
  atMs: number;
  title: string;
  body: string;
  occurrenceKey: string | null;
  stepId: ID | null;
  taskId: ID | null;
  icon: string | null;
  color: string | null;
  /** "soon" only: when the task/appointment starts (the notification counts down to it). */
  startMs?: number;
};

function startLabel(occ: Occurrence, atMs: number): string {
  const mins = Math.round((occ.startMs - atMs) / 60_000);
  if (mins <= 0) return `${occ.title} begint nu`;
  if (mins < 60) return `${occ.title} over ${mins} min (${occ.start})`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${occ.title} over ${h} u${m ? ` ${m} min` : ""} (${occ.start})`;
}

/** Reminders for prep steps and moment starts in (fromMs, toMs]. Done steps are skipped. */
export function agendaReminders(
  occurrences: Occurrence[],
  fromMs: number,
  toMs: number,
  opts: { prep: boolean; start: boolean },
): Reminder[] {
  const out: Reminder[] = [];
  for (const occ of occurrences) {
    if (occ.allDay) continue;
    if (opts.prep) {
      for (const e of prepEntries(occ)) {
        if (!e.step.remind || e.done) continue;
        if (e.atMs <= fromMs || e.atMs > toMs) continue;
        if (e.step.offsetMin === 0 && occ.remindAtStart && opts.start) continue; // merged into the start reminder
        out.push({
          id: `prep:${occ.key}:${e.step.id}`,
          kind: "prep",
          atMs: e.atMs,
          title: e.step.title,
          body: startLabel(occ, e.atMs),
          occurrenceKey: occ.key,
          stepId: e.step.id,
          taskId: null,
          icon: occ.icon,
          color: occ.color,
        });
      }
    }
    if (opts.start && occ.remindAtStart && occ.startMs > fromMs && occ.startMs <= toMs) {
      const open = prepEntries(occ).filter((e) => !e.done).length;
      out.push({
        id: `start:${occ.key}`,
        kind: "start",
        atMs: occ.startMs,
        title: occ.title,
        body: open > 0 ? `Begint nu · nog ${open} voorbereiding${open === 1 ? "" : "en"} open` : `Begint nu · tot ${occ.end}`,
        occurrenceKey: occ.key,
        stepId: null,
        taskId: null,
        icon: occ.icon,
        color: occ.color,
      });
    }
  }
  return out.sort((a, b) => a.atMs - b.atMs);
}

// ---- Conflicts & free time ---------------------------------------------------

/** Keys of timed occurrences that overlap another one. */
export function conflicts(occurrences: Occurrence[]): Set<string> {
  const timed = occurrences.filter((o) => !o.allDay).sort((a, b) => a.startMs - b.startMs);
  const out = new Set<string>();
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length; j++) {
      if (timed[j].startMs >= timed[i].endMs) break;
      out.add(timed[i].key);
      out.add(timed[j].key);
    }
  }
  return out;
}

export type Interval = { startMs: number; endMs: number };

/** Free intervals inside [fromMs, toMs] not covered by timed occurrences (+ buffer). */
export function freeIntervals(
  occurrences: Occurrence[],
  fromMs: number,
  toMs: number,
  bufferMin = 0,
  minLengthMin = 1,
): Interval[] {
  const busy = occurrences
    .filter((o) => !o.allDay && o.endMs > fromMs && o.startMs < toMs)
    .map((o) => ({ startMs: o.startMs - bufferMin * 60_000, endMs: o.endMs + bufferMin * 60_000 }))
    .sort((a, b) => a.startMs - b.startMs);
  const out: Interval[] = [];
  let cursor = fromMs;
  for (const b of busy) {
    if (b.startMs > cursor) out.push({ startMs: cursor, endMs: Math.min(b.startMs, toMs) });
    cursor = Math.max(cursor, b.endMs);
    if (cursor >= toMs) break;
  }
  if (cursor < toMs) out.push({ startMs: cursor, endMs: toMs });
  return out.filter((i) => i.endMs - i.startMs >= minLengthMin * 60_000);
}

/** The occurrence happening at `ms` (timed only), preferring the one that started last. */
export function currentOccurrence(occurrences: Occurrence[], ms: number): Occurrence | null {
  let best: Occurrence | null = null;
  for (const o of occurrences) {
    if (o.allDay || o.startMs > ms || o.endMs <= ms) continue;
    if (!best || o.startMs > best.startMs) best = o;
  }
  return best;
}

export function nextOccurrence(occurrences: Occurrence[], ms: number): Occurrence | null {
  let best: Occurrence | null = null;
  for (const o of occurrences) {
    if (o.allDay || o.startMs <= ms) continue;
    if (!best || o.startMs < best.startMs) best = o;
  }
  return best;
}

/** Minutes an occurrence lasts. */
export function occurrenceMinutes(o: Occurrence): number {
  return Math.round((o.endMs - o.startMs) / 60_000);
}

/** Week grid helper: occurrences grouped per day for the 7 days starting `weekStart`. */
export function weekColumns(src: AgendaSource, weekStart: DateKey): { date: DateKey; items: Occurrence[] }[] {
  const all = occurrencesBetween(src, weekStart, addDays(weekStart, 6));
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekStart, i);
    return { date, items: all.filter((o) => o.date === date) };
  });
}

/** Days until a date key from today (negative = past). Re-exported for UI convenience. */
export const daysFromToday = (d: DateKey, today: DateKey) => diffDays(d, today);
