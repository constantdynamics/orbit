export type TaskPriority = "high" | "medium" | "low";
export type RecurringType = "none" | "daily" | "weekly" | "monthly";

export type Task = {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  completed: boolean;
  deadline: string | null;
  timeslot: string | null;
  recurring: RecurringType;
  parent_id: string | null;
  subtasks: Task[];
  order_index: number;
  created_at: string;
  estimatedMinutes: number | null;
  linkedHabitId: string | null;
};

let _taskId = 0;
export function genTaskId() {
  return `task-${++_taskId}-${Date.now()}`;
}

export const priorityConfig: Record<TaskPriority, { label: string; color: string; icon: string }> = {
  high: { label: "Hoog", color: "#ef4444", icon: "\u{1F534}" },
  medium: { label: "Midden", color: "#f59e0b", icon: "\u{1F7E1}" },
  low: { label: "Laag", color: "#10b981", icon: "\u{1F7E2}" },
};

export const recurringLabels: Record<RecurringType, string> = {
  none: "Eenmalig",
  daily: "Dagelijks",
  weekly: "Wekelijks",
  monthly: "Maandelijks",
};

export const defaultTasks: Task[] = [
  {
    id: genTaskId(),
    title: "E-mails beantwoorden",
    description: "Beantwoord alle openstaande e-mails",
    priority: "high",
    completed: false,
    deadline: new Date(Date.now() + 86400000).toISOString(),
    timeslot: "09:00",
    recurring: "daily",
    parent_id: null,
    subtasks: [
      {
        id: genTaskId(),
        title: "Werk e-mails",
        description: "",
        priority: "high",
        completed: false,
        deadline: null,
        timeslot: null,
        recurring: "none",
        parent_id: null,
        subtasks: [],
        order_index: 0,
        created_at: new Date().toISOString(),
        estimatedMinutes: 15,
        linkedHabitId: null,
      },
      {
        id: genTaskId(),
        title: "Persoonlijke e-mails",
        description: "",
        priority: "medium",
        completed: true,
        deadline: null,
        timeslot: null,
        recurring: "none",
        parent_id: null,
        subtasks: [],
        order_index: 1,
        created_at: new Date().toISOString(),
        estimatedMinutes: 10,
        linkedHabitId: null,
      },
    ],
    order_index: 0,
    created_at: new Date().toISOString(),
    estimatedMinutes: 30,
    linkedHabitId: null,
  },
  {
    id: genTaskId(),
    title: "Boodschappen doen",
    description: "Weekboodschappen bij de supermarkt",
    priority: "medium",
    completed: false,
    deadline: new Date(Date.now() + 172800000).toISOString(),
    timeslot: "14:00",
    recurring: "weekly",
    parent_id: null,
    subtasks: [],
    order_index: 1,
    created_at: new Date().toISOString(),
    estimatedMinutes: 60,
    linkedHabitId: null,
  },
  {
    id: genTaskId(),
    title: "Administratie afhandelen",
    description: "Facturen betalen en boekhouding bijwerken",
    priority: "high",
    completed: false,
    deadline: new Date(Date.now() + 259200000).toISOString(),
    timeslot: "10:00",
    recurring: "monthly",
    parent_id: null,
    subtasks: [],
    order_index: 2,
    created_at: new Date().toISOString(),
    estimatedMinutes: 45,
    linkedHabitId: null,
  },
  {
    id: genTaskId(),
    title: "Kamer opruimen",
    description: "",
    priority: "low",
    completed: true,
    deadline: null,
    timeslot: null,
    recurring: "none",
    parent_id: null,
    subtasks: [],
    order_index: 3,
    created_at: new Date().toISOString(),
    estimatedMinutes: 20,
    linkedHabitId: null,
  },
];
