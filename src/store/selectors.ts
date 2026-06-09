import type { EngineSnapshot } from "@/domain/engine/candidates";
import type { AppState, Task } from "@/domain/types";

export function selectEngineSnapshot(s: AppState): EngineSnapshot {
  return { tasks: s.tasks, habits: s.habits, weekPlan: s.weekPlan, history: s.history, settings: s.settings };
}

export const selectOpenTasks = (s: AppState): Task[] =>
  s.tasks.filter((t) => !t.completed).sort((a, b) => a.order_index - b.order_index);

export function selectTodayActivities(s: AppState, dayIndex: number) {
  return (s.weekPlan?.activities ?? []).filter((a) => a.dayIndex === dayIndex);
}
