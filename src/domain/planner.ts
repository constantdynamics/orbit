// Day planner: the morning proposal. Fills the free time between agenda
// occurrences with today's tasks (fixed-time tasks at their time, the rest by
// priority/urgency), inserting breaks after long stretches. Pure.
import { freeIntervals, type Interval } from "./agenda";
import { at, atMin, ceilToStep, diffDays, fromKey, hhmmOf, toMin } from "./dates";
import type { DateKey, Occurrence, PlanItem, Settings, Task } from "./types";

export type PlanSettings = Pick<Settings, "wake" | "sleep" | "focusMinutes" | "breakMinutes" | "winddown">;

export type PlanInput = {
  date: DateKey;
  nowMs: number;
  occurrences: Occurrence[];
  /** Candidate tasks: open, due on/before `date`. */
  tasks: Task[];
  settings: PlanSettings;
};

export type PlanResult = {
  items: PlanItem[];
  /** Tasks that did not fit. */
  overflow: Task[];
  /** Free minutes left after planning. */
  freeMin: number;
};

const MIN_BLOCK = 15;
const DEFAULT_TASK_MIN = 30;
const MAX_TASK_MIN = 120;
const WORK_BEFORE_BREAK = 90;
const WINDDOWN_MIN = 60;

export function dayWindow(date: DateKey, nowMs: number, s: PlanSettings): Interval {
  const wake = at(date, s.wake);
  let sleepMin = toMin(s.sleep);
  if (sleepMin <= toMin(s.wake)) sleepMin += 1440;
  const end = atMin(date, sleepMin - (s.winddown.enabled ? WINDDOWN_MIN : 0));
  const isToday = nowMs >= fromKey(date).getTime() && nowMs < atMin(date, 1440);
  const start = isToday ? Math.max(wake, ceilToStep(nowMs, 15)) : wake;
  return { startMs: start, endMs: Math.max(start, end) };
}

function priorityRank(t: Task): number {
  return t.priority === 1 ? 0 : t.priority === 2 ? 1 : t.priority === 3 ? 3 : 2;
}

function taskMinutes(t: Task): number {
  const est = t.estimateMin ?? DEFAULT_TASK_MIN;
  return Math.min(MAX_TASK_MIN, Math.max(MIN_BLOCK, Math.round(est / 5) * 5));
}

/** Remove [s,e) from the interval list. */
function carve(free: Interval[], s: number, e: number): Interval[] {
  const out: Interval[] = [];
  for (const i of free) {
    if (e <= i.startMs || s >= i.endMs) {
      out.push(i);
      continue;
    }
    if (s > i.startMs) out.push({ startMs: i.startMs, endMs: s });
    if (e < i.endMs) out.push({ startMs: e, endMs: i.endMs });
  }
  return out.filter((i) => i.endMs - i.startMs >= MIN_BLOCK * 60_000);
}

export function proposeDayPlan(input: PlanInput, newId: () => string): PlanResult {
  const { date, nowMs, occurrences, settings } = input;
  const win = dayWindow(date, nowMs, settings);
  let free = freeIntervals(occurrences, win.startMs, win.endMs, 5, MIN_BLOCK);

  const tasks = input.tasks
    .filter((t) => !t.doneAt && !t.deletedAt && t.due && t.due <= date)
    .sort(
      (a, b) =>
        priorityRank(a) - priorityRank(b) ||
        diffDays(a.due!, b.due!) ||
        (a.estimateMin ?? DEFAULT_TASK_MIN) - (b.estimateMin ?? DEFAULT_TASK_MIN) ||
        a.order - b.order,
    );

  type Placed = { startMs: number; endMs: number; task: Task | null };
  const placed: Placed[] = [];
  const overflow: Task[] = [];
  const breakMs = settings.breakMinutes * 60_000;

  /** Minutes of back-to-back work (placed items, not agenda) ending at `ms`. */
  const streakEndingAt = (ms: number): number => {
    let cursor = ms;
    let total = 0;
    for (;;) {
      const prev = placed.find((p) => p.endMs <= cursor && cursor - p.endMs <= 5 * 60_000);
      if (!prev || !prev.task) return total;
      total += (prev.endMs - prev.startMs) / 60_000;
      cursor = prev.startMs;
    }
  };

  // 1) Tasks with a time sit at that time when it is free.
  const flexible: Task[] = [];
  for (const t of tasks) {
    if (t.dueTime && t.due === date) {
      const s = at(date, t.dueTime);
      const e = s + taskMinutes(t) * 60_000;
      if (free.some((i) => s >= i.startMs && e <= i.endMs)) {
        placed.push({ startMs: s, endMs: e, task: t });
        free = carve(free, s, e);
        continue;
      }
    }
    flexible.push(t);
  }

  // 2) The rest: earliest slot that fits, with a break first after ~90 min of work.
  for (const t of flexible) {
    const need = taskMinutes(t) * 60_000;
    let done = false;
    for (const slot of free) {
      const streak = streakEndingAt(slot.startMs);
      const wantsBreak = breakMs > 0 && streak >= 30 && streak + need / 60_000 > WORK_BEFORE_BREAK;
      const lead = wantsBreak ? breakMs : 0;
      if (slot.endMs - slot.startMs < lead + need) continue;
      if (wantsBreak) {
        placed.push({ startMs: slot.startMs, endMs: slot.startMs + breakMs, task: null });
      }
      placed.push({ startMs: slot.startMs + lead, endMs: slot.startMs + lead + need, task: t });
      free = carve(free, slot.startMs, slot.startMs + lead + need);
      done = true;
      break;
    }
    if (!done) overflow.push(t);
  }

  placed.sort((a, b) => a.startMs - b.startMs);
  const items: PlanItem[] = placed.map((p) =>
    p.task
      ? { id: newId(), kind: "task", taskId: p.task.id, title: p.task.title, start: hhmmOf(p.startMs), durationMin: Math.round((p.endMs - p.startMs) / 60_000) }
      : { id: newId(), kind: "break", taskId: null, title: "Pauze", start: hhmmOf(p.startMs), durationMin: settings.breakMinutes },
  );
  const freeMin = Math.round(free.reduce((s, i) => s + (i.endMs - i.startMs), 0) / 60_000);
  return { items, overflow, freeMin };
}

function minToHHMM(min: number): string {
  const m = Math.max(0, Math.round(min));
  return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Shift one plan item by `deltaMin`, keeping it inside the day. */
export function shiftItem(items: PlanItem[], id: string, deltaMin: number): PlanItem[] {
  return items
    .map((it) => (it.id === id ? { ...it, start: minToHHMM(Math.min(1439 - it.durationMin, Math.max(0, toMin(it.start) + deltaMin))) } : it))
    .sort((a, b) => toMin(a.start) - toMin(b.start));
}

/** The plan item running at `nowMin` (minutes since midnight). */
export function currentPlanItem(items: PlanItem[], nowMin: number): PlanItem | null {
  return items.find((it) => toMin(it.start) <= nowMin && nowMin < toMin(it.start) + it.durationMin) ?? null;
}

// ---- Wind-down ---------------------------------------------------------------

export type WinddownStep = { id: string; title: string; icon: string; offsetMin: number };

export const WINDDOWN_STEPS: WinddownStep[] = [
  { id: "wd-screens", title: "Schermen weg", icon: "device-mobile", offsetMin: 60 },
  { id: "wd-lights", title: "Lichten dimmen", icon: "lightbulb", offsetMin: 45 },
  { id: "wd-read", title: "Lezen of rustig aan", icon: "book-open", offsetMin: 30 },
  { id: "wd-bed", title: "Naar bed", icon: "bed", offsetMin: 10 },
];

/** Wind-down timeline for the night of `date` (steps before `sleep`). */
export function winddownTimeline(date: DateKey, s: Pick<Settings, "wake" | "sleep">): { step: WinddownStep; atMs: number; time: string }[] {
  let sleepMin = toMin(s.sleep);
  if (sleepMin <= toMin(s.wake)) sleepMin += 1440;
  return WINDDOWN_STEPS.map((step) => {
    const atMs = atMin(date, sleepMin - step.offsetMin);
    return { step, atMs, time: hhmmOf(atMs) };
  });
}
