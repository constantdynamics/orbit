import type {
  AppState, BossBattle, Challenge, DailyChallengeProgress, EngineWeights,
  Habit, HistoryEvent, PlannedActivity, Settings, Task, TimerSession, WeekPlannerState,
} from "@/domain/types";

export type EntityKey =
  | "tasks" | "habits" | "planned_activities" | "timer_sessions"
  | "challenges" | "boss_battles" | "history_events" | "space_settings";

export const COLLECTION_KEYS: EntityKey[] = [
  "tasks", "habits", "planned_activities", "timer_sessions",
  "challenges", "boss_battles", "history_events",
];

// Entities that support soft-delete (tombstones). Append-only logs do not.
export const TOMBSTONE_KEYS = new Set<EntityKey>([
  "tasks", "habits", "planned_activities", "challenges", "boss_battles",
]);

export type Row = { id: string; data: unknown };

export const SETTINGS_ROW_ID = "settings";

export type SettingsBlob = {
  settings: Settings;
  engineWeights: EngineWeights;
  dailyChallengeProgress: DailyChallengeProgress | null;
  weekPlanner?: WeekPlannerState;
};

export function extractRows(state: AppState, key: EntityKey): Row[] {
  switch (key) {
    case "tasks": return state.tasks.map((t) => ({ id: t.id, data: t }));
    case "habits": return state.habits.map((h) => ({ id: h.id, data: h }));
    case "planned_activities": return (state.weekPlan?.activities ?? []).map((a) => ({ id: a.id, data: a }));
    case "timer_sessions": return state.timerSessions.map((s) => ({ id: s.id, data: s }));
    case "challenges": return state.challenges.map((c) => ({ id: c.id, data: c }));
    case "boss_battles": return state.bossBattles.map((b) => ({ id: b.id, data: b }));
    case "history_events": return state.history.map((e) => ({ id: e.id, data: e }));
    case "space_settings":
      return [{
        id: SETTINGS_ROW_ID,
        data: {
          settings: state.settings,
          engineWeights: state.engineWeights,
          dailyChallengeProgress: state.dailyChallengeProgress,
          weekPlanner: state.weekPlanner,
        } as SettingsBlob,
      }];
  }
}

// Apply a remote row into the app state (used by realtime + initial load merge).
export function applyUpsert(state: AppState, key: EntityKey, data: unknown): AppState {
  switch (key) {
    case "tasks": return { ...state, tasks: upsertById(state.tasks, data as Task) };
    case "habits": return { ...state, habits: upsertById(state.habits, data as Habit) };
    case "timer_sessions": return { ...state, timerSessions: upsertById(state.timerSessions, data as TimerSession) };
    case "challenges": return { ...state, challenges: upsertById(state.challenges, data as Challenge) };
    case "boss_battles": return { ...state, bossBattles: upsertById(state.bossBattles, data as BossBattle) };
    case "history_events": return { ...state, history: upsertById(state.history, data as HistoryEvent) };
    case "planned_activities": {
      const a = data as PlannedActivity;
      const plan = state.weekPlan ?? { id: "remote", weekLabel: "Deze week", activities: [], createdAt: new Date().toISOString() };
      return { ...state, weekPlan: { ...plan, activities: upsertById(plan.activities, a) } };
    }
    case "space_settings": {
      const blob = data as SettingsBlob;
      return {
        ...state,
        settings: blob.settings ?? state.settings,
        engineWeights: blob.engineWeights ?? state.engineWeights,
        dailyChallengeProgress: blob.dailyChallengeProgress ?? state.dailyChallengeProgress,
        weekPlanner: blob.weekPlanner ?? state.weekPlanner,
      };
    }
  }
}

export function applyRemove(state: AppState, key: EntityKey, id: string): AppState {
  switch (key) {
    case "tasks": return { ...state, tasks: state.tasks.filter((t) => t.id !== id) };
    case "habits": return { ...state, habits: state.habits.filter((h) => h.id !== id) };
    case "challenges": return { ...state, challenges: state.challenges.filter((c) => c.id !== id) };
    case "boss_battles": return { ...state, bossBattles: state.bossBattles.filter((b) => b.id !== id) };
    case "planned_activities":
      return state.weekPlan ? { ...state, weekPlan: { ...state.weekPlan, activities: state.weekPlan.activities.filter((a) => a.id !== id) } } : state;
    default:
      return state;
  }
}

function upsertById<T extends { id: string }>(arr: T[], item: T): T[] {
  return arr.some((x) => x.id === item.id) ? arr.map((x) => (x.id === item.id ? item : x)) : [...arr, item];
}
