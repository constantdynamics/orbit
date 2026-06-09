import { weeklyDoneCount } from "../habits/logic";
import { dayIndexMonday, daysSince } from "../time";
import type {
  EnergyLevel, Habit, HistoryEvent, Settings, SuggestionKind,
  Task, TaskPriority, TimeOfDay, UserContext, WeekPlan,
} from "../types";

export type EngineSnapshot = {
  tasks: Task[];
  habits: Habit[];
  weekPlan: WeekPlan | null;
  history: HistoryEvent[];
  settings: Settings;
};

export type Candidate = {
  kind: SuggestionKind;
  refId: string; // real entity id, or "fb:slug" for fallbacks
  title: string;
  icon: string;
  estimatedMinutes: number | null;
  deadline?: string | null;
  priority?: TaskPriority;
  daysSinceDone?: number;
  weeklyGap?: number;
  goal?: number;
  outdoor?: boolean;
  preferredTimeOfDay?: TimeOfDay[];
  energyCost?: EnergyLevel;
  plannedStart?: string | null;
  checklist?: string[];
};

const OUTDOOR_RE = /hardlo|wandel|fiets|buiten|run|loop/i;

function effortFromMinutes(min: number | null): EnergyLevel {
  if (min == null) return "medium";
  if (min >= 60) return "high";
  if (min >= 25) return "medium";
  return "low";
}

function todFromTime(t: string | null | undefined): TimeOfDay[] | undefined {
  if (!t) return undefined;
  const h = Number(t.split(":")[0]);
  if (Number.isNaN(h)) return undefined;
  if (h < 12) return ["ochtend"];
  if (h < 17) return ["middag"];
  if (h < 22) return ["avond"];
  return ["nacht"];
}

const FALLBACKS: Candidate[] = [
  { kind: "fallback", refId: "fb:opruimen", title: "Even opruimen", icon: "🧹", estimatedMinutes: 20, energyCost: "low", preferredTimeOfDay: ["middag", "avond"] },
  { kind: "fallback", refId: "fb:wandeling", title: "Korte wandeling", icon: "🚶", estimatedMinutes: 15, energyCost: "low", outdoor: true },
  { kind: "fallback", refId: "fb:lezen", title: "Lezen", icon: "📖", estimatedMinutes: 30, energyCost: "low", preferredTimeOfDay: ["avond"] },
  { kind: "fallback", refId: "fb:stretch", title: "Stretchen", icon: "🧘", estimatedMinutes: 10, energyCost: "low" },
  { kind: "fallback", refId: "fb:muziek", title: "Muziek & ontspannen", icon: "🎵", estimatedMinutes: 20, energyCost: "low", preferredTimeOfDay: ["avond"] },
  { kind: "fallback", refId: "fb:focus", title: "Diepe focus-sessie", icon: "💻", estimatedMinutes: 90, energyCost: "high", preferredTimeOfDay: ["ochtend", "middag"] },
  { kind: "fallback", refId: "fb:mealprep", title: "Meal prep", icon: "🍳", estimatedMinutes: 60, energyCost: "medium" },
];

export function buildCandidates(snapshot: EngineSnapshot, ctx: UserContext): Candidate[] {
  const now = new Date(ctx.now);
  const todayIdx = dayIndexMonday(now);
  const out: Candidate[] = [];

  // Tasks (incomplete, top-level)
  for (const t of snapshot.tasks) {
    if (t.completed) continue;
    out.push({
      kind: "task",
      refId: t.id,
      title: t.title,
      icon: "📝",
      estimatedMinutes: t.estimatedMinutes ?? 30,
      deadline: t.deadline,
      priority: t.priority,
      energyCost: effortFromMinutes(t.estimatedMinutes),
      outdoor: OUTDOOR_RE.test(t.title),
      preferredTimeOfDay: todFromTime(t.timeslot),
    });
  }

  // Habits
  for (const h of snapshot.habits) {
    if (h.archived) continue;
    if (h.battle_mode) {
      out.push({
        kind: "habit",
        refId: h.id,
        title: h.name,
        icon: h.icon,
        estimatedMinutes: 1,
        energyCost: "low",
        daysSinceDone: daysSince(h.last_done, now),
      });
      continue;
    }
    if (h.weekly[todayIdx]) continue; // already done today
    out.push({
      kind: "habit",
      refId: h.id,
      title: h.name,
      icon: h.icon,
      estimatedMinutes: 30,
      weeklyGap: Math.max(0, h.goal - weeklyDoneCount(h)),
      goal: h.goal,
      daysSinceDone: daysSince(h.last_done, now),
      energyCost: h.category === "sport" ? "high" : "low",
      outdoor: OUTDOOR_RE.test(h.name),
      preferredTimeOfDay: todFromTime(h.scheduled_time),
    });
  }

  // Today's planned activities
  for (const a of snapshot.weekPlan?.activities ?? []) {
    if (a.dayIndex !== todayIdx) continue;
    out.push({
      kind: "activity",
      refId: a.id,
      title: a.customName || a.activity,
      icon: "🏃",
      estimatedMinutes: a.durationMinutes,
      plannedStart: a.startTime,
      energyCost: "high",
      outdoor: OUTDOOR_RE.test(a.activity),
      preferredTimeOfDay: a.slot === "ochtend" ? ["ochtend"] : a.slot === "middag" ? ["middag"] : ["avond"],
      checklist: a.prepSteps.map((s) => s.label),
    });
  }

  // Fallbacks (always available)
  out.push(...FALLBACKS.map((f) => ({ ...f })));

  return out;
}
