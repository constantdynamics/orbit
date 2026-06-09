import { makeId } from "./ids";
import type { Task, TaskPriority, RecurringType } from "./types";

export const priorityConfig: Record<TaskPriority, { label: string; color: string; icon: string }> = {
  high: { label: "Hoog", color: "#ef4444", icon: "🔴" },
  medium: { label: "Midden", color: "#f59e0b", icon: "🟡" },
  low: { label: "Laag", color: "#10b981", icon: "🟢" },
};

export const recurringLabels: Record<RecurringType, string> = {
  none: "Eenmalig",
  daily: "Dagelijks",
  weekly: "Wekelijks",
  monthly: "Maandelijks",
};

export function makeTask(partial: Partial<Task> & { title: string }): Task {
  return {
    id: makeId("task"),
    description: "",
    priority: "medium",
    completed: false,
    deadline: null,
    timeslot: null,
    recurring: "none",
    parent_id: null,
    subtasks: [],
    order_index: 0,
    created_at: new Date().toISOString(),
    estimatedMinutes: null,
    linkedHabitId: null,
    ...partial,
  };
}

export function isOverdue(task: Task, now: Date = new Date()): boolean {
  if (!task.deadline || task.completed) return false;
  return new Date(task.deadline).getTime() < now.getTime();
}
