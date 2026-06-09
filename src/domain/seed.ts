import { defaultWeights } from "./engine/learning";
import { makeHabit } from "./habits/logic";
import { makeTask } from "./tasks";
import { makeId } from "./ids";
import { todayKey } from "./time";
import type { AppState, BossBattle, Challenge, Habit, Settings, Task } from "./types";

export const STATE_VERSION = 1;

export const defaultSettings: Settings = {
  energy: "medium",
  mood: "neutral",
  weatherEnabled: false,
  coords: null,
  notificationsEnabled: false,
  onboarded: false,
  theme: {
    mode: "dark",
    accent: "#6c63ff",
    accent2: "#ff6584",
    customAccent: "",
    customAccent2: "",
    compactView: false,
  },
};

function daysAgoISO(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}
function dateKeyAgo(days: number): string {
  return todayKey(new Date(Date.now() - days * 86_400_000));
}

export function defaultTasks(): Task[] {
  return [
    makeTask({
      title: "E-mails beantwoorden",
      description: "Beantwoord alle openstaande e-mails",
      priority: "high",
      deadline: daysAgoISO(-1),
      timeslot: "09:00",
      recurring: "daily",
      order_index: 0,
      estimatedMinutes: 30,
      subtasks: [
        makeTask({ title: "Werk e-mails", priority: "high", estimatedMinutes: 15, order_index: 0 }),
        makeTask({ title: "Persoonlijke e-mails", priority: "medium", completed: true, estimatedMinutes: 10, order_index: 1 }),
      ],
    }),
    makeTask({
      title: "Boodschappen doen",
      description: "Weekboodschappen bij de supermarkt",
      priority: "medium",
      deadline: daysAgoISO(-2),
      timeslot: "14:00",
      recurring: "weekly",
      order_index: 1,
      estimatedMinutes: 60,
    }),
    makeTask({
      title: "Administratie afhandelen",
      description: "Facturen betalen en boekhouding bijwerken",
      priority: "high",
      deadline: daysAgoISO(-3),
      timeslot: "10:00",
      recurring: "monthly",
      order_index: 2,
      estimatedMinutes: 45,
    }),
    makeTask({
      title: "Kamer opruimen",
      priority: "low",
      completed: true,
      order_index: 3,
      estimatedMinutes: 20,
    }),
  ];
}

export function defaultHabits(): Habit[] {
  return [
    makeHabit({
      name: "Sporten",
      icon: "🏋️",
      color: "#6c63ff",
      streak: 12,
      weekly: [true, true, false, true, false, false, false],
      goal: 4,
      scheduled_time: "08:00",
      milestones_reached: [7],
      streak_history: [3, 7, 5, 10, 14, 8, 2, 6],
      personal_record: 14,
      category: "sport",
      last_done: daysAgoISO(2),
    }),
    makeHabit({
      name: "Lezen",
      icon: "📚",
      color: "#ff6584",
      streak: 5,
      weekly: [true, true, true, true, true, false, false],
      goal: 5,
      reminder_time: "21:00",
      streak_history: [2, 4, 3, 7, 1],
      personal_record: 7,
      category: "mentaal",
      last_done: daysAgoISO(0),
    }),
    makeHabit({
      name: "Meditatie",
      icon: "🧘",
      color: "#43e97b",
      streak: 3,
      weekly: [false, true, false, true, false, false, false],
      goal: 3,
      scheduled_time: "07:00",
      streak_history: [1, 2, 5],
      personal_record: 5,
      category: "mentaal",
      last_done: daysAgoISO(1),
    }),
    makeHabit({
      name: "Water drinken",
      icon: "💧",
      color: "#00b4d8",
      streak: 8,
      weekly: [true, true, true, true, true, false, false],
      goal: 7,
      reminder_time: "10:00",
      milestones_reached: [7],
      streak_history: [4, 7, 3, 6, 10, 2],
      personal_record: 10,
      category: "gezondheid",
      last_done: daysAgoISO(0),
    }),
    makeHabit({
      name: "Goede houding",
      icon: "🧑‍💻",
      color: "#a855f7",
      battle_mode: true,
      battle_question: "Zit of sta je rechtop?",
      battle_cooldown_minutes: 15,
      battle_today: { good: 5, bad: 2, entries: [] },
      battle_history: {
        [dateKeyAgo(1)]: { good: 6, bad: 3, entries: [] },
        [dateKeyAgo(2)]: { good: 4, bad: 4, entries: [] },
      },
      streak: 2,
      category: "gezondheid",
    }),
    makeHabit({
      name: "Focus",
      icon: "🎯",
      color: "#f97316",
      battle_mode: true,
      battle_question: "Ben je gefocust op je taak?",
      battle_cooldown_minutes: 10,
      battle_today: { good: 3, bad: 1, entries: [] },
      battle_history: { [dateKeyAgo(1)]: { good: 7, bad: 2, entries: [] } },
      streak: 3,
      category: "productiviteit",
    }),
  ];
}

export function defaultChallenges(): Challenge[] {
  const now = new Date().toISOString();
  return [
    { id: makeId("ch"), title: "8 glazen water", description: "Blijf gehydrateerd vandaag", icon: "💧", target: 8, progress: 3, deadline: null, createdAt: now, done: false },
    { id: makeId("ch"), title: "10 min mediteren", description: "Even rust voor je hoofd", icon: "🧘", target: 1, progress: 0, deadline: null, createdAt: now, done: false },
    { id: makeId("ch"), title: "30 min lezen", description: "Voed je geest", icon: "📚", target: 1, progress: 0, deadline: null, createdAt: now, done: false },
    { id: makeId("ch"), title: "10.000 stappen", description: "Kom in beweging", icon: "🚶", target: 10000, progress: 4200, deadline: null, createdAt: now, done: false },
  ];
}

export function defaultBossBattles(): BossBattle[] {
  const now = new Date().toISOString();
  const steps = (labels: string[]) => labels.map((label) => ({ id: makeId("step"), label, done: false }));
  return [
    {
      id: makeId("boss"),
      title: "Grote schoonmaak",
      description: "Versla het huis, kamer voor kamer",
      icon: "🧹",
      steps: steps(["Keuken", "Badkamer", "Slaapkamer", "Woonkamer", "Ramen lappen"]),
      createdAt: now,
    },
    {
      id: makeId("boss"),
      title: "Side project lanceren",
      description: "Van idee naar online in stappen",
      icon: "🚀",
      steps: steps(["Idee uitwerken", "MVP bouwen", "Testen", "Online zetten", "Delen met vrienden"]),
      createdAt: now,
    },
  ];
}

export function seedState(): AppState {
  return {
    version: STATE_VERSION,
    hydrated: false,
    syncStatus: "local",
    tasks: defaultTasks(),
    habits: defaultHabits(),
    weekPlan: null,
    timerSessions: [],
    challenges: defaultChallenges(),
    bossBattles: defaultBossBattles(),
    dailyChallengeProgress: null,
    history: [],
    engineWeights: { ...defaultWeights },
    settings: defaultSettings,
  };
}
