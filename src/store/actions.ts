import { nudgeWeights } from "@/domain/engine/learning";
import { rolloverWeekIfNeeded } from "@/domain/habits/logic";
import { makeId } from "@/domain/ids";
import { seedState } from "@/domain/seed";
import { makeTask } from "@/domain/tasks";
import { deriveTimeOfDay } from "@/domain/time";
import type {
  AppState, BossBattle, Challenge, EnergyLevel, Habit, HistoryEvent, HistoryEventType,
  Mood, PlannedActivity, Settings, Suggestion, SuggestionKind, Task, ThemePrefs, TimerSession,
  WeekBlock, WeekCategory, WeekPlan,
} from "@/domain/types";
import { store } from "./instance";
import { migrate } from "./migrations";

const set = (updater: (s: AppState) => AppState) => store.dispatch(updater);

function event(type: HistoryEventType, refId: string | null, kind?: SuggestionKind): HistoryEvent {
  return { id: makeId("ev"), at: new Date().toISOString(), type, refId, kind, timeOfDay: deriveTimeOfDay(new Date()) };
}
const pushHistory = (s: AppState, e: HistoryEvent): HistoryEvent[] => {
  const next = [...s.history, e];
  return next.length > 200 ? next.slice(-200) : next;
};

export const actions = {
  // ---- Tasks ----
  addTask(partial: Partial<Task> & { title: string }) {
    set((s) => {
      const order = s.tasks.reduce((m, t) => Math.max(m, t.order_index), -1) + 1;
      return { ...s, tasks: [...s.tasks, makeTask({ ...partial, order_index: order })] };
    });
  },
  updateTask(updated: Task) {
    set((s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === updated.id ? updated : t)) }));
  },
  toggleTaskDone(id: string) {
    set((s) => {
      let nowDone = false;
      const tasks = s.tasks.map((t) => {
        if (t.id !== id) return t;
        nowDone = !t.completed;
        return { ...t, completed: nowDone };
      });
      return { ...s, tasks, history: nowDone ? pushHistory(s, event("task_done", id, "task")) : s.history };
    });
  },
  toggleSubtask(taskId: string, subId: string) {
    set((s) => ({
      ...s,
      tasks: s.tasks.map((t) =>
        t.id !== taskId
          ? t
          : { ...t, subtasks: t.subtasks.map((sub) => (sub.id === subId ? { ...sub, completed: !sub.completed } : sub)) },
      ),
    }));
  },
  deleteTask(id: string) {
    set((s) => ({ ...s, tasks: s.tasks.filter((t) => t.id !== id) }));
  },
  reorderTasks(orderedIds: string[]) {
    set((s) => {
      const byId = new Map(s.tasks.map((t) => [t.id, t]));
      const reordered = orderedIds
        .map((id, i) => {
          const t = byId.get(id);
          return t ? { ...t, order_index: i } : null;
        })
        .filter((t): t is Task => t !== null);
      const rest = s.tasks.filter((t) => !orderedIds.includes(t.id));
      return { ...s, tasks: [...reordered, ...rest] };
    });
  },

  // ---- Habits ----
  saveHabit(habit: Habit) {
    set((s) => {
      const exists = s.habits.some((h) => h.id === habit.id);
      return { ...s, habits: exists ? s.habits.map((h) => (h.id === habit.id ? habit : h)) : [...s.habits, habit] };
    });
  },
  deleteHabit(id: string) {
    set((s) => ({ ...s, habits: s.habits.filter((h) => h.id !== id) }));
  },
  recordHabitDone(id: string) {
    set((s) => ({ ...s, history: pushHistory(s, event("habit_done", id, "habit")) }));
  },
  // Clear the ma..zo checkmarks once a new week starts. No-op (same state
  // reference, so no re-render/persist) when every habit is already current.
  rolloverWeeklyHabits() {
    set((s) => {
      const now = new Date();
      let changed = false;
      const habits = s.habits.map((h) => {
        const next = rolloverWeekIfNeeded(h, now);
        if (next !== h) changed = true;
        return next;
      });
      return changed ? { ...s, habits } : s;
    });
  },

  // ---- Planning ----
  setWeekPlan(plan: WeekPlan | null) {
    set((s) => ({ ...s, weekPlan: plan }));
  },
  upsertActivity(activity: PlannedActivity) {
    set((s) => {
      const plan: WeekPlan = s.weekPlan ?? { id: makeId("plan"), weekLabel: "Deze week", activities: [], createdAt: new Date().toISOString() };
      const exists = plan.activities.some((a) => a.id === activity.id);
      const activities = exists ? plan.activities.map((a) => (a.id === activity.id ? activity : a)) : [...plan.activities, activity];
      return { ...s, weekPlan: { ...plan, activities } };
    });
  },
  deleteActivity(id: string) {
    set((s) => (s.weekPlan ? { ...s, weekPlan: { ...s.weekPlan, activities: s.weekPlan.activities.filter((a) => a.id !== id) } } : s));
  },
  togglePrep(activityId: string, prepId: string) {
    set((s) => {
      if (!s.weekPlan) return s;
      const activities = s.weekPlan.activities.map((a) =>
        a.id !== activityId ? a : { ...a, prepSteps: a.prepSteps.map((p) => (p.id === prepId ? { ...p, done: !p.done } : p)) },
      );
      return { ...s, weekPlan: { ...s.weekPlan, activities } };
    });
  },

  // ---- Week planner ("De week van") ----
  setWeekLabel(label: string) {
    set((s) => ({ ...s, weekPlanner: { ...s.weekPlanner, label } }));
  },
  upsertBlock(block: WeekBlock) {
    set((s) => {
      const exists = s.weekPlanner.blocks.some((b) => b.id === block.id);
      const blocks = exists
        ? s.weekPlanner.blocks.map((b) => (b.id === block.id ? block : b))
        : [...s.weekPlanner.blocks, block];
      return { ...s, weekPlanner: { ...s.weekPlanner, blocks } };
    });
  },
  deleteBlock(id: string) {
    set((s) => ({ ...s, weekPlanner: { ...s.weekPlanner, blocks: s.weekPlanner.blocks.filter((b) => b.id !== id) } }));
  },
  upsertWeekCategory(cat: WeekCategory) {
    set((s) => {
      const exists = s.weekPlanner.categories.some((c) => c.id === cat.id);
      const categories = exists
        ? s.weekPlanner.categories.map((c) => (c.id === cat.id ? cat : c))
        : [...s.weekPlanner.categories, cat];
      return { ...s, weekPlanner: { ...s.weekPlanner, categories } };
    });
  },
  deleteWeekCategory(id: string) {
    set((s) => ({
      ...s,
      weekPlanner: {
        ...s.weekPlanner,
        categories: s.weekPlanner.categories.filter((c) => c.id !== id),
        blocks: s.weekPlanner.blocks.filter((b) => b.categoryId !== id), // drop now-orphaned blocks
      },
    }));
  },

  // ---- Timer ----
  addTimerSession(session: TimerSession) {
    set((s) => ({
      ...s,
      timerSessions: [...s.timerSessions, session],
      history: pushHistory(s, event("timer_completed", session.taskId, "task")),
    }));
  },

  // ---- Gamification ----
  upsertChallenge(c: Challenge) {
    set((s) => {
      const exists = s.challenges.some((x) => x.id === c.id);
      return { ...s, challenges: exists ? s.challenges.map((x) => (x.id === c.id ? c : x)) : [...s.challenges, c] };
    });
  },
  deleteChallenge(id: string) {
    set((s) => ({ ...s, challenges: s.challenges.filter((c) => c.id !== id) }));
  },
  upsertBoss(b: BossBattle) {
    set((s) => {
      const exists = s.bossBattles.some((x) => x.id === b.id);
      return { ...s, bossBattles: exists ? s.bossBattles.map((x) => (x.id === b.id ? b : x)) : [...s.bossBattles, b] };
    });
  },
  deleteBoss(id: string) {
    set((s) => ({ ...s, bossBattles: s.bossBattles.filter((b) => b.id !== id) }));
  },

  // ---- Engine feedback ----
  acceptSuggestion(sg: Suggestion) {
    set((s) => ({
      ...s,
      history: pushHistory(s, event("suggestion_accepted", sg.refId, sg.kind)),
      engineWeights: nudgeWeights(s.engineWeights, sg.dominantFactor, true),
    }));
  },
  rejectSuggestion(sg: Suggestion) {
    set((s) => ({
      ...s,
      history: pushHistory(s, event("suggestion_rejected", sg.refId, sg.kind)),
      engineWeights: nudgeWeights(s.engineWeights, sg.dominantFactor, false),
    }));
  },

  // ---- Settings / theme ----
  updateSettings(patch: Partial<Settings>) {
    set((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
  },
  updateTheme(patch: Partial<ThemePrefs>) {
    set((s) => ({ ...s, settings: { ...s.settings, theme: { ...s.settings.theme, ...patch } } }));
  },
  setEnergy(energy: EnergyLevel) {
    set((s) => ({ ...s, settings: { ...s.settings, energy } }));
  },
  setMood(mood: Mood) {
    set((s) => ({ ...s, settings: { ...s.settings, mood } }));
  },
  setOnboarded(onboarded: boolean) {
    set((s) => ({ ...s, settings: { ...s.settings, onboarded } }));
  },
  resetWeights() {
    set((s) => ({ ...s, engineWeights: { ...seedState().engineWeights } }));
  },
  // Remove every seeded "DEMO:" item across the app, in one shot.
  clearDemoData() {
    const isDemo = (t: string) => t.trim().toUpperCase().startsWith("DEMO:");
    set((s) => ({
      ...s,
      tasks: s.tasks.filter((t) => !isDemo(t.title)),
      habits: s.habits.filter((h) => !isDemo(h.name)),
      challenges: s.challenges.filter((c) => !isDemo(c.title)),
      bossBattles: s.bossBattles.filter((b) => !isDemo(b.title)),
      weekPlanner: { ...s.weekPlanner, blocks: s.weekPlanner.blocks.filter((b) => !b.demo && !isDemo(b.title)) },
    }));
  },
  resetAll() {
    set(() => ({ ...seedState(), hydrated: true, syncStatus: store.getState().syncStatus }));
  },
  importState(data: Partial<AppState>) {
    // migrate() backfills fields added since the backup was exported; keep the
    // live sync status — importing shouldn't flip the badge back to "local".
    set(() => ({ ...seedState(), ...(migrate(data) ?? {}), hydrated: true, syncStatus: store.getState().syncStatus }));
  },
};

export type Actions = typeof actions;
