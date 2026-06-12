// ============================================================================
// Orbit domain types — single source of truth. Pure types, no React/runtime.
// ============================================================================

// ---- Tasks ----
export type TaskPriority = "high" | "medium" | "low";
export type RecurringType = "none" | "daily" | "weekly" | "monthly";

export type Task = {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  completed: boolean;
  deadline: string | null; // ISO
  timeslot: string | null; // "HH:mm"
  recurring: RecurringType;
  parent_id: string | null;
  subtasks: Task[];
  order_index: number;
  created_at: string; // ISO
  estimatedMinutes: number | null;
  linkedHabitId: string | null;
};

// ---- Habits ----
export type TrophyLevel = "bronze" | "silver" | "gold" | "diamond";
export type Trophy = { level: TrophyLevel; name: string; requiredDays: number; emoji: string };

export type RacePosition = { value: number; label: string; isPersonalRecord: boolean; isCurrent: boolean };
export type RaceData = {
  positions: RacePosition[];
  currentPosition: number;
  totalPositions: number;
  nextTarget?: { value: number; position: number };
};

export type BattleEntry = { timestamp: number; result: "good" | "bad" };
export type BattleDayData = { good: number; bad: number; entries: BattleEntry[] };
export type BattlePreset = { category: string; name: string; question: string; icon: string };

export type HabitCategory =
  | "sport" | "mentaal" | "gezondheid" | "productiviteit" | "sociaal" | "overig";

export type Habit = {
  id: string;
  name: string;
  icon: string;
  color: string;
  streak: number;
  weekly: boolean[]; // length 7, ma..zo
  goal: number; // days per week
  archived: boolean;
  reminder_time: string | null;
  scheduled_time: string | null;
  streak_freezes: number;
  milestones_reached: number[];
  streak_history: number[];
  personal_record: number;
  // Battle mode
  battle_mode: boolean;
  battle_question: string | null;
  battle_cooldown_minutes: number;
  battle_cooldown_end: number | null;
  battle_today: BattleDayData;
  battle_history: Record<string, BattleDayData>;
  category: HabitCategory;
  flexibleGoal: boolean;
  last_done: string | null; // ISO date of last completion (engine signal)
  // Monday date-key ("YYYY-MM-DD") of the week `weekly` belongs to.
  // null = legacy/new habit: the next rollover check adopts the current week
  // without clearing, so existing checkmarks survive the upgrade.
  week_anchor: string | null;
};

// ---- Planning ----
export type ActivityType =
  | "hardlopen" | "gym" | "zwemmen" | "fietsen" | "yoga"
  | "voetbal" | "tennis" | "wandelen" | "groepsles" | "anders";
export type DaySlot = "ochtend" | "middag" | "avond";

export type PrepStep = {
  id: string;
  label: string;
  offsetMinutes: number; // minutes before activity start
  duration: number;
  done: boolean;
};

export type PlannedActivity = {
  id: string;
  activity: ActivityType;
  customName?: string;
  day: string; // "Maandag"
  dayIndex: number; // 0=ma..6=zo
  slot: DaySlot;
  startTime: string; // "HH:mm"
  durationMinutes: number;
  prepSteps: PrepStep[];
  notes: string;
};

export type WeekPlan = { id: string; weekLabel: string; activities: PlannedActivity[]; createdAt: string };

// ---- Week planner ("De week van") ----
// A recurring "template week" laid out as a visual grid. Blocks repeat by day-of-week.
export type WeekSummaryMode = "none" | "hours" | "day";
export type WeekCategory = {
  id: string;
  name: string;
  color: string; // hex
  icon: string;
  summary: WeekSummaryMode; // how it surfaces in the top badges
};
export type WeekBlock = {
  id: string;
  day: number; // 0=ma .. 6=zo
  start: string; // "HH:mm"
  end: string; // "HH:mm"
  title: string;
  categoryId: string;
  icon: string;
  color: string | null; // optional per-block override of the category color
  allDay: boolean;
  recurring: boolean;
  demo: boolean;
};
export type WeekPlannerState = {
  label: string;
  blocks: WeekBlock[];
  categories: WeekCategory[];
};

// ---- Timer ----
export type TimerMode = "focus" | "pomodoro" | "break";
export type TimerSession = {
  id: string;
  mode: TimerMode;
  minutes: number;
  taskId: string | null;
  label: string | null;
  completedAt: string; // ISO
};

// ---- Gamification ----
export type Challenge = {
  id: string;
  title: string;
  description: string;
  icon: string;
  target: number;
  progress: number;
  deadline: string | null;
  createdAt: string;
  done: boolean;
};
export type BossStep = { id: string; label: string; done: boolean };
export type BossBattle = {
  id: string;
  title: string;
  description: string;
  icon: string;
  steps: BossStep[];
  createdAt: string;
};
export type DailyChallengeProgress = {
  dateKey: string;
  challengeId: string;
  progress: number;
  target: number;
};

// ---- Context / engine ----
export type EnergyLevel = "low" | "medium" | "high";
export type TimeOfDay = "ochtend" | "middag" | "avond" | "nacht";
export type Mood = "good" | "neutral" | "no_zin";

export type WeatherSummary = "good" | "ok" | "bad";
export type WeatherSnapshot = {
  tempC: number;
  precipitationMm: number;
  isDay: boolean;
  code: number;
  summary: WeatherSummary;
  fetchedAt: string; // ISO
};

export type UserContext = {
  now: string; // ISO
  availableMinutes: number;
  timeOfDay: TimeOfDay;
  dayOfWeek: number; // 0=ma..6=zo
  energy: EnergyLevel;
  mood: Mood;
  weather?: WeatherSnapshot;
};

export type ScoreFactor =
  | "timeFit" | "urgency" | "habitNeed" | "energyMatch"
  | "timeOfDayFit" | "weatherFit" | "variety" | "mood";
export type EngineWeights = Record<ScoreFactor, number>;

export type SuggestionKind = "task" | "habit" | "activity" | "fallback";
export type Suggestion = {
  id: string;
  kind: SuggestionKind;
  refId: string | null;
  title: string;
  icon: string;
  estimatedMinutes: number | null;
  score: number;
  breakdown: Partial<Record<ScoreFactor, number>>;
  dominantFactor: ScoreFactor;
  reason: string;
  checklist?: string[];
  suggestedTimerMinutes?: number;
};

// ---- History ----
export type HistoryEventType =
  | "habit_done" | "task_done" | "suggestion_accepted"
  | "suggestion_rejected" | "timer_completed" | "activity_done";
export type HistoryEvent = {
  id: string;
  at: string; // ISO
  type: HistoryEventType;
  refId: string | null;
  kind?: SuggestionKind;
  timeOfDay?: TimeOfDay;
};

// ---- Settings / theme ----
export type ThemeMode = "dark" | "light" | "auto";
export type ThemePrefs = {
  mode: ThemeMode;
  accent: string;
  accent2: string;
  customAccent: string;
  customAccent2: string;
  compactView: boolean;
};
export type Settings = {
  energy: EnergyLevel;
  mood: Mood;
  weatherEnabled: boolean;
  coords: { lat: number; lon: number } | null;
  notificationsEnabled: boolean;
  theme: ThemePrefs;
  onboarded: boolean;
  hiddenTabs: string[]; // TabIds the user has switched off in the bottom nav
};

// ---- App state ----
export type SyncStatus = "local" | "syncing" | "synced" | "offline";
export type AppState = {
  version: number;
  hydrated: boolean;
  syncStatus: SyncStatus;
  tasks: Task[];
  habits: Habit[];
  weekPlan: WeekPlan | null;
  weekPlanner: WeekPlannerState;
  timerSessions: TimerSession[];
  challenges: Challenge[];
  bossBattles: BossBattle[];
  dailyChallengeProgress: DailyChallengeProgress | null;
  history: HistoryEvent[];
  engineWeights: EngineWeights;
  settings: Settings;
};

// ---- Sync / persistence ----
export type SyncEntity =
  | "tasks" | "habits" | "planned_activities" | "timer_sessions"
  | "challenges" | "boss_battles" | "history_events" | "space_settings";
