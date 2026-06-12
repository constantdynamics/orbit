import { makeId } from "../ids";
import { todayKey } from "../time";
import { mondayOf } from "../week";
import type { BattleDayData, Habit, RaceData, RacePosition, Trophy } from "../types";
import { MILESTONE_THRESHOLDS, TROPHIES } from "./presets";

export function emptyBattleDay(): BattleDayData {
  return { good: 0, bad: 0, entries: [] };
}

export function makeHabit(
  overrides: Partial<Habit> & { name: string; icon: string; color: string },
): Habit {
  return {
    id: makeId("habit"),
    streak: 0,
    weekly: [false, false, false, false, false, false, false],
    goal: 5,
    archived: false,
    reminder_time: null,
    scheduled_time: null,
    streak_freezes: 3,
    milestones_reached: [],
    streak_history: [],
    personal_record: 0,
    battle_mode: false,
    battle_question: null,
    battle_cooldown_minutes: 10,
    battle_cooldown_end: null,
    battle_today: emptyBattleDay(),
    battle_history: {},
    category: "overig",
    flexibleGoal: true,
    last_done: null,
    week_anchor: null,
    ...overrides,
  };
}

// ---- Weekly rollover ----
export function currentWeekAnchor(now: Date): string {
  return todayKey(mondayOf(0, now));
}

// Clears the ma..zo checkmarks when a new week starts. Streaks, records,
// trophies and battle data are untouched. A habit without an anchor (legacy
// data, fresh habit) adopts the current week as-is instead of being cleared.
export function rolloverWeekIfNeeded(habit: Habit, now: Date): Habit {
  const wk = currentWeekAnchor(now);
  const anchor = habit.week_anchor ?? null;
  if (anchor === wk) return habit;
  if (anchor == null) return { ...habit, week_anchor: wk };
  return { ...habit, week_anchor: wk, weekly: [false, false, false, false, false, false, false] };
}

// ---- Trophies & milestones ----
export function getEarnedTrophies(streak: number): Trophy[] {
  return TROPHIES.filter((t) => streak >= t.requiredDays);
}

export function getNextTrophy(streak: number): Trophy | null {
  return TROPHIES.find((t) => streak < t.requiredDays) || null;
}

export function getNextMilestone(streak: number): number | null {
  return MILESTONE_THRESHOLDS.find((m) => streak < m) ?? null;
}

// ---- Race visualization ----
export function calculateRaceData(habit: Habit): RaceData {
  const history = habit.streak_history;
  if (history.length === 0) {
    return {
      positions: [{ value: habit.streak, label: "Nu", isPersonalRecord: true, isCurrent: true }],
      currentPosition: 1,
      totalPositions: 1,
    };
  }
  const all = new Set<number>(history);
  all.add(habit.streak);
  const sorted = Array.from(all).sort((a, b) => b - a).slice(0, 10);
  const pr = sorted[0];
  const positions: RacePosition[] = sorted.map((value) => ({
    value,
    label: value === habit.streak ? "Nu" : `${value}d`,
    isPersonalRecord: value === pr,
    isCurrent: value === habit.streak,
  }));
  const idx = sorted.indexOf(habit.streak);
  const currentPosition = idx >= 0 ? idx + 1 : sorted.length + 1;
  let nextTarget: RaceData["nextTarget"];
  if (currentPosition > 1) {
    const nextValue = sorted[currentPosition - 2];
    if (nextValue !== undefined) nextTarget = { value: nextValue, position: currentPosition - 1 };
  }
  return { positions, currentPosition, totalPositions: positions.length, nextTarget };
}

// ---- Battle helpers ----
export function getBattleBalance(day: BattleDayData): number {
  return day.good - day.bad;
}
export function getBattleRatio(day: BattleDayData): number {
  const total = day.good + day.bad;
  return total === 0 ? 0.5 : day.good / total;
}
export function getBalanceColor(balance: number): string {
  if (balance > 0) return "#22c55e";
  if (balance < 0) return "#ef4444";
  return "#fbbf24";
}
export function getRatioColor(ratio: number): string {
  if (ratio <= 0.3) return "#ef4444";
  if (ratio <= 0.5) return "#f97316";
  if (ratio <= 0.6) return "#fbbf24";
  if (ratio <= 0.8) return "#84cc16";
  return "#22c55e";
}
export function isBattleCooldownActive(habit: Habit, now: Date): boolean {
  return habit.battle_cooldown_end != null && now.getTime() < habit.battle_cooldown_end;
}
export function getCooldownRemaining(habit: Habit, now: Date): number {
  if (!habit.battle_cooldown_end) return 0;
  return Math.max(0, habit.battle_cooldown_end - now.getTime());
}
export function formatCooldown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function calculateBattleStreak(history: Record<string, BattleDayData>, now: Date): number {
  let streak = 0;
  for (let i = 0; i < 365; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const day = history[todayKey(d)];
    if (!day || day.good + day.bad === 0) {
      if (i <= 1) continue; // today/yesterday may be empty
      break;
    }
    if (day.good - day.bad <= 0) break;
    streak++;
  }
  return streak;
}

export function resetBattleDayIfNeeded(habit: Habit, now: Date): Habit {
  const entries = habit.battle_today.entries;
  if (entries.length === 0) return habit;
  const lastDate = todayKey(new Date(entries[entries.length - 1].timestamp));
  if (lastDate !== todayKey(now)) {
    return {
      ...habit,
      battle_history: { ...habit.battle_history, [lastDate]: habit.battle_today },
      battle_today: emptyBattleDay(),
    };
  }
  return habit;
}

// ---- Mutations (pure; return new habit + side-effect descriptors) ----
export type HabitMutationResult = {
  habit: Habit;
  milestoneReached: number | null;
  trophyEarned: Trophy | null;
};

export function weeklyDoneCount(habit: Habit): number {
  return habit.weekly.filter(Boolean).length;
}

export function toggleHabitDay(habit: Habit, dayIdx: number, now: Date): HabitMutationResult {
  const wasDone = habit.weekly[dayIdx];
  const weekly = habit.weekly.slice();
  weekly[dayIdx] = !wasDone;

  let streak = habit.streak;
  let last_done = habit.last_done;
  if (!wasDone) {
    streak = habit.streak + 1;
    last_done = now.toISOString();
  } else {
    streak = Math.max(0, habit.streak - 1);
  }

  const personal_record = Math.max(habit.personal_record, streak);

  const milestones_reached = habit.milestones_reached.slice();
  let milestoneReached: number | null = null;
  for (const m of MILESTONE_THRESHOLDS) {
    if (streak >= m && !milestones_reached.includes(m)) {
      milestones_reached.push(m);
      milestoneReached = m;
    }
  }

  const before = getEarnedTrophies(habit.streak).length;
  const earned = getEarnedTrophies(streak);
  const trophyEarned = !wasDone && earned.length > before ? earned[earned.length - 1] : null;

  return {
    habit: { ...habit, weekly, streak, last_done, personal_record, milestones_reached },
    milestoneReached: wasDone ? null : milestoneReached,
    trophyEarned,
  };
}

export function applyBattleCheckIn(habit: Habit, result: "good" | "bad", now: Date): Habit {
  const base = resetBattleDayIfNeeded(habit, now);
  const battle_today: BattleDayData = {
    good: base.battle_today.good + (result === "good" ? 1 : 0),
    bad: base.battle_today.bad + (result === "bad" ? 1 : 0),
    entries: [...base.battle_today.entries, { timestamp: now.getTime(), result }],
  };
  const history = { ...base.battle_history, [todayKey(now)]: battle_today };
  return {
    ...base,
    battle_today,
    battle_cooldown_end: now.getTime() + base.battle_cooldown_minutes * 60_000,
    streak: calculateBattleStreak(history, now),
    last_done: now.toISOString(),
  };
}
