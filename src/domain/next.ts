// "Wat nu?" — the deterministic next-best-step engine. Given the clock, the
// agenda, the day plan and the tasks, it ranks what to do right now and says
// why in one short Dutch line. No questions asked; time and energy can be
// overridden by the UI. Pure.
import { currentOccurrence, nextOccurrence, prepEntries } from "./agenda";
import { addDays, at, atMin, dateKey, diffDays, durationLabel, toMin } from "./dates";
import { normalizeName } from "./parse";
import { currentPlanItem, WINDDOWN_STEPS } from "./planner";
import { isOpen } from "./tasks";
import type {
  DateKey, DayPlan, Energy, ID, IconName, Occurrence, Settings, Task, TaskList,
} from "./types";

export type NextKind = "moment-now" | "moment-soon" | "prep" | "plan" | "break" | "task" | "winddown" | "sleep" | "plan-day" | "free";

export type NextStep = {
  /** Stable key, e.g. "task:<id>" — used for "andere suggestie". */
  id: string;
  kind: NextKind;
  title: string;
  reason: string;
  icon: IconName;
  color: string | null;
  /** Suggested timer length; null ⇒ no timer for this step. */
  minutes: number | null;
  taskId: ID | null;
  occurrenceKey: string | null;
  stepId: ID | null;
  score: number;
};

export type NextInput = {
  nowMs: number;
  /** Occurrences of today and tomorrow. */
  occurrences: Occurrence[];
  tasks: Task[];
  lists: Record<ID, TaskList>;
  dayPlan: DayPlan | null;
  settings: Pick<Settings, "energy" | "focusMinutes" | "breakMinutes" | "sleep" | "wake" | "winddown">;
  /** UI overrides ("ik heb 30 min", "weinig energie"). */
  energy?: Energy | null;
  availableMin?: number | null;
  /** Step ids the user skipped. */
  skip?: string[];
};

export type NextContext = {
  current: Occurrence | null;
  next: Occurrence | null;
  /** Free minutes from now until the next commitment (null = rest of the day, or night). */
  freeMin: number | null;
  energy: Energy;
  /** Between bedtime and the alarm. */
  night: boolean;
};

export type NextResult = { top: NextStep | null; alternatives: NextStep[]; context: NextContext };

/** Activities longer than this are "containers" (Werk 9–17) rather than the step itself. */
const CONTAINER_MIN = 120;

export function inferEnergy(nowMs: number): Energy {
  const h = new Date(nowMs).getHours();
  if (h >= 6 && h < 12) return "high";
  if (h >= 12 && h < 17) return "medium";
  return "low";
}

const lateLabel = (days: number) => (days === 1 ? "Te laat sinds gisteren" : `${days} dagen te laat`);

function taskIcon(t: Task, lists: Record<ID, TaskList>): IconName {
  const l = t.listId ? lists[t.listId] : undefined;
  return l && !l.deletedAt ? l.icon : "check-circle";
}

export function nextSteps(input: NextInput): NextResult {
  const { nowMs, occurrences, settings } = input;
  const today: DateKey = dateKey(new Date(nowMs));
  const nowMin = Math.floor((nowMs - atMin(today, 0)) / 60_000);
  const skip = new Set(input.skip ?? []);
  const energy: Energy = input.energy ?? settings.energy ?? inferEnergy(nowMs);

  const current = currentOccurrence(occurrences, nowMs);
  const next = nextOccurrence(occurrences, nowMs);
  const wakeMin = toMin(settings.wake);
  const sleepMin = toMin(settings.sleep) <= wakeMin ? toMin(settings.sleep) + 1440 : toMin(settings.sleep);
  const sleepMs = atMin(today, sleepMin);
  // Night: after today's bedtime, or after yesterday's bedtime and before today's alarm.
  const night = nowMs >= sleepMs || (nowMs < atMin(today, wakeMin) && nowMs >= atMin(addDays(today, -1), sleepMin));
  const horizon = Math.min(next ? next.startMs : Infinity, sleepMs);
  const freeComputed = night || horizon === Infinity ? null : Math.max(0, Math.round((horizon - nowMs) / 60_000));
  const freeMin = input.availableMin ?? freeComputed;

  const steps: NextStep[] = [];
  const push = (s: NextStep) => {
    if (!skip.has(s.id)) steps.push(s);
  };

  // 1) Something short is happening right now → that is the step.
  const container = current && (current.endMs - current.startMs) / 60_000 > CONTAINER_MIN ? current : null;
  if (current && !container) {
    const left = Math.max(1, Math.round((current.endMs - nowMs) / 60_000));
    push({
      id: `occ:${current.key}`,
      kind: "moment-now",
      title: current.title,
      reason: `Nu bezig · tot ${current.end}`,
      icon: current.icon ?? "calendar-dots",
      color: current.color,
      minutes: left,
      taskId: null,
      occurrenceKey: current.key,
      stepId: null,
      score: 100,
    });
  }

  // 2) Prep steps that are due (or nearly) for anything in the next 24 hours.
  for (const occ of occurrences) {
    if (occ.allDay || occ.endMs <= nowMs || occ.startMs - nowMs > 24 * 3_600_000) continue;
    for (const e of prepEntries(occ)) {
      if (e.done || e.atMs > nowMs + 10 * 60_000) continue;
      const late = Math.max(0, Math.round((nowMs - e.atMs) / 60_000));
      const startsIn = Math.round((occ.startMs - nowMs) / 60_000);
      push({
        id: `prep:${occ.key}:${e.step.id}`,
        kind: "prep",
        title: e.step.title,
        reason:
          startsIn > 0
            ? `Voor ${occ.title} om ${occ.start} · over ${durationLabel(startsIn)}`
            : `Voor ${occ.title} · is al begonnen`,
        icon: occ.icon ?? "list-checks",
        color: occ.color,
        minutes: null,
        taskId: null,
        occurrenceKey: occ.key,
        stepId: e.step.id,
        score: 90 + Math.min(5, late / 10),
      });
    }
  }

  // 3) Something starts within 30 minutes.
  if (next && next.startMs - nowMs <= 30 * 60_000 && !next.allDay) {
    const mins = Math.max(1, Math.round((next.startMs - nowMs) / 60_000));
    push({
      id: `soon:${next.key}`,
      kind: "moment-soon",
      title: `Zo meteen: ${next.title}`,
      reason: `Begint om ${next.start} · over ${mins} min`,
      icon: next.icon ?? "clock",
      color: next.color,
      minutes: null,
      taskId: null,
      occurrenceKey: next.key,
      stepId: null,
      score: 80,
    });
  }

  // 4) The accepted day plan says what now.
  if (input.dayPlan && input.dayPlan.status === "accepted" && input.dayPlan.date === today) {
    const item = currentPlanItem(input.dayPlan.items, nowMin);
    if (item) {
      const left = toMin(item.start) + item.durationMin - nowMin;
      if (item.kind === "break") {
        push({
          id: `plan:${item.id}`,
          kind: "break",
          title: "Pauze",
          reason: `Volgens je dagplan · tot ${fmt(toMin(item.start) + item.durationMin)}`,
          icon: "coffee",
          color: null,
          minutes: Math.max(1, left),
          taskId: null,
          occurrenceKey: null,
          stepId: null,
          score: 70,
        });
      } else {
        const task = item.taskId ? input.tasks.find((t) => t.id === item.taskId) : undefined;
        if (!task || isOpen(task)) {
          push({
            id: task ? `task:${task.id}` : `plan:${item.id}`,
            kind: "plan",
            title: task?.title ?? item.title,
            reason: `Volgens je dagplan · tot ${fmt(toMin(item.start) + item.durationMin)}`,
            icon: task ? taskIcon(task, input.lists) : "target",
            color: null,
            minutes: Math.max(5, left),
            taskId: task?.id ?? null,
            occurrenceKey: null,
            stepId: null,
            score: 85,
          });
        }
      }
    }
  }

  // 5) Wind-down in the last hour before sleep.
  if (settings.winddown.enabled && nowMs < sleepMs && sleepMs - nowMs <= 60 * 60_000) {
    const minsLeft = (sleepMs - nowMs) / 60_000;
    const step = [...WINDDOWN_STEPS].reverse().find((s) => s.offsetMin >= minsLeft) ?? WINDDOWN_STEPS[0];
    push({
      id: `wd:${step.id}`,
      kind: "winddown",
      title: step.title,
      reason: `Afbouwen · slapen om ${settings.sleep}`,
      icon: step.icon,
      color: null,
      minutes: null,
      taskId: null,
      occurrenceKey: null,
      stepId: step.id,
      score: 75,
    });
  }

  // 5b) Night: sleep beats every task (but not something that is happening or about to).
  if (night) {
    push({
      id: "sleep",
      kind: "sleep",
      title: "Tijd om te slapen",
      reason: `Je wekker gaat om ${settings.wake}${next ? `. Daarna: ${next.title} om ${next.start}` : ""}.`,
      icon: "moon-stars",
      color: null,
      minutes: null,
      taskId: null,
      occurrenceKey: null,
      stepId: null,
      score: 79.5,
    });
  }

  // 6) Tasks.
  const contextName = container ? normalizeName(container.title) : null;
  for (const t of input.tasks) {
    if (!isOpen(t) || !t.due) continue;
    const days = diffDays(today, t.due);
    const soon = days < 0 && days >= -2 && t.priority === 1; // high prio, due within 2 days
    if (days < 0 && !soon) continue;
    let score = 0;
    const why: { w: number; text: string }[] = [];
    if (days > 0) {
      score += 30 + Math.min(days, 7) * 2;
      why.push({ w: 30, text: lateLabel(days) });
    } else if (days === 0 && t.dueTime) {
      const until = at(today, t.dueTime) - nowMs;
      if (until <= 120 * 60_000) {
        score += 28;
        why.push({ w: 28, text: until <= 0 ? `Gepland om ${t.dueTime}` : `Om ${t.dueTime}` });
      } else {
        score += 12;
        why.push({ w: 8, text: `Vandaag om ${t.dueTime}` });
      }
    } else if (days === 0) {
      score += 18;
      why.push({ w: 10, text: "Staat voor vandaag" });
    } else {
      score += 6;
      why.push({ w: 6, text: "Binnenkort" });
    }
    const prio = t.priority === 1 ? 20 : t.priority === 2 ? 10 : t.priority === 3 ? 0 : 6;
    score += prio;
    if (t.priority === 1) why.push({ w: 20, text: "Hoge prioriteit" });

    const est = t.estimateMin;
    if (freeMin !== null) {
      if (est !== null && est <= freeMin) {
        score += 10;
        why.push({ w: 9, text: `Past in je vrije ${durationLabel(freeMin)}` });
        if (freeMin <= 20 && est <= 15) score += 8;
      } else if (est !== null && est > freeMin) {
        score -= 25;
      } else if (freeMin < 20) {
        score -= 5;
      }
    }
    if (t.energy) {
      if (t.energy === energy) {
        score += 8;
        why.push({ w: 7, text: energy === "high" ? "Past bij je energie nu" : energy === "low" ? "Licht klusje voor nu" : "Past bij je energie" });
      } else if (t.energy === "high" && energy === "low") {
        score -= 12;
      }
    }
    if (contextName && t.listId) {
      const l = input.lists[t.listId];
      if (l && !l.deletedAt && normalizeName(l.name) === contextName) {
        score += 15;
        why.push({ w: 15, text: `Hoort bij ${l.name} (nu)` });
      }
    }
    const minutes = Math.max(5, Math.min(est ?? settings.focusMinutes, freeMin ?? Infinity, 90));
    push({
      id: `task:${t.id}`,
      kind: "task",
      title: t.title,
      reason: why.sort((a, b) => b.w - a.w).slice(0, 2).map((x) => x.text).join(" · "),
      icon: taskIcon(t, input.lists),
      color: null,
      minutes: Math.round(minutes),
      taskId: t.id,
      occurrenceKey: null,
      stepId: null,
      score: Math.min(79, Math.max(1, score)),
    });
  }

  // Dedupe (plan + task may point at the same task): keep the highest score.
  const byId = new Map<string, NextStep>();
  for (const s of steps) {
    const prev = byId.get(s.id);
    if (!prev || prev.score < s.score) byId.set(s.id, s);
  }
  const ranked = [...byId.values()].sort((a, b) => b.score - a.score);

  // 7) Nothing to do → plan the day (mornings) or enjoy the free time.
  if (ranked.filter((s) => s.kind !== "moment-now").length === 0) {
    const planned = input.dayPlan && input.dayPlan.date === today && input.dayPlan.status !== "draft";
    const hasTodayTasks = input.tasks.some((t) => isOpen(t) && !!t.due && t.due <= today);
    if (!planned && hasTodayTasks && new Date(nowMs).getHours() < 12) {
      const s: NextStep = {
        id: "plan-day",
        kind: "plan-day",
        title: "Plan je dag",
        reason: "Ik verdeel je taken over de vrije tijd van vandaag",
        icon: "path",
        color: null,
        minutes: null,
        taskId: null,
        occurrenceKey: null,
        stepId: null,
        score: 20,
      };
      if (!skip.has(s.id)) ranked.push(s);
    }
    const s: NextStep = {
      id: "free",
      kind: "free",
      title: next && next.date === today ? `Vrij tot ${next.start}` : "Vrije tijd",
      reason: "Niets dringends. Pauze, of kijk vooruit naar Binnenkort",
      icon: "coffee",
      color: null,
      minutes: settings.breakMinutes || null,
      taskId: null,
      occurrenceKey: null,
      stepId: null,
      score: 5,
    };
    ranked.push(s);
  }

  return {
    top: ranked[0] ?? null,
    alternatives: ranked.slice(1, 4),
    context: { current, next, freeMin, energy, night },
  };
}

function fmt(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
