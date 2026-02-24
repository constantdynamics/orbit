export type TrophyLevel = "bronze" | "silver" | "gold" | "diamond";

export type Trophy = {
  level: TrophyLevel;
  name: string;
  requiredDays: number;
  emoji: string;
};

export const TROPHIES: Trophy[] = [
  { level: "bronze", name: "Brons", requiredDays: 3, emoji: "\u{1F949}" },
  { level: "silver", name: "Zilver", requiredDays: 7, emoji: "\u{1F948}" },
  { level: "gold", name: "Goud", requiredDays: 14, emoji: "\u{1F947}" },
  { level: "diamond", name: "Diamant", requiredDays: 30, emoji: "\u{1F48E}" },
];

export type RacePosition = {
  value: number;
  label: string;
  isPersonalRecord: boolean;
  isCurrent: boolean;
};

export type RaceData = {
  positions: RacePosition[];
  currentPosition: number;
  totalPositions: number;
  nextTarget?: { value: number; position: number };
};

// Battle check-in entry (from HabitBattle)
export type BattleEntry = {
  timestamp: number;
  result: "good" | "bad";
};

// Daily battle data
export type BattleDayData = {
  good: number;
  bad: number;
  entries: BattleEntry[];
};

// Battle preset (from HabitBattle's 50 presets)
export type BattlePreset = {
  category: string;
  name: string;
  question: string;
  icon: string;
};

// Habit categories (#17)
export type HabitCategory = "sport" | "mentaal" | "gezondheid" | "productiviteit" | "sociaal" | "overig";

export const habitCategories: Record<HabitCategory, { label: string; icon: string }> = {
  sport: { label: "Sport", icon: "\u{1F3CB}" },
  mentaal: { label: "Mentaal", icon: "\u{1F9E0}" },
  gezondheid: { label: "Gezondheid", icon: "\u{1F48A}" },
  productiviteit: { label: "Productiviteit", icon: "\u{1F4CB}" },
  sociaal: { label: "Sociaal", icon: "\u{1F91D}" },
  overig: { label: "Overig", icon: "\u{1F4CC}" },
};

export type Habit = {
  id: string;
  name: string;
  icon: string;
  color: string;
  streak: number;
  weekly: boolean[];
  goal: number;
  archived: boolean;
  reminder_time: string | null;
  scheduled_time: string | null;
  streak_freezes: number;
  milestones_reached: number[];
  streak_history: number[];
  personal_record: number;
  // Battle mode fields (from HabitBattle)
  battle_mode: boolean;
  battle_question: string | null;
  battle_cooldown_minutes: number;
  battle_cooldown_end: number | null;
  battle_today: BattleDayData;
  battle_history: Record<string, BattleDayData>;
  // Habit category (#17)
  category: HabitCategory;
  // Flexible weekly goal (#24)
  flexibleGoal: boolean;
};

export const MILESTONE_THRESHOLDS = [7, 14, 30, 60, 100, 200, 365];

let _id = 0;
function genId() {
  return `habit-${++_id}-${Date.now()}`;
}

export function getEarnedTrophies(streak: number): Trophy[] {
  return TROPHIES.filter((t) => streak >= t.requiredDays);
}

export function getNextTrophy(streak: number): Trophy | null {
  return TROPHIES.find((t) => streak < t.requiredDays) || null;
}

export function calculateRaceData(habit: Habit): RaceData {
  const history = habit.streak_history;
  if (history.length === 0) {
    return {
      positions: [
        {
          value: habit.streak,
          label: "Nu",
          isPersonalRecord: true,
          isCurrent: true,
        },
      ],
      currentPosition: 1,
      totalPositions: 1,
    };
  }

  const allValues = new Set<number>();
  history.forEach((v) => allValues.add(v));
  allValues.add(habit.streak);

  const sorted = Array.from(allValues).sort((a, b) => b - a);
  const topValues = sorted.slice(0, 10);
  const pr = topValues[0];

  const positions: RacePosition[] = topValues.map((value) => ({
    value,
    label: value === habit.streak ? "Nu" : `${value}d`,
    isPersonalRecord: value === pr,
    isCurrent: value === habit.streak,
  }));

  const currentIdx = topValues.indexOf(habit.streak);
  const currentPosition = currentIdx >= 0 ? currentIdx + 1 : topValues.length + 1;

  let nextTarget: RaceData["nextTarget"] | undefined;
  if (currentPosition > 1) {
    const nextPos = topValues[currentPosition - 2];
    if (nextPos !== undefined) {
      nextTarget = { value: nextPos, position: currentPosition - 1 };
    }
  }

  return {
    positions,
    currentPosition,
    totalPositions: positions.length,
    nextTarget,
  };
}

// Battle helpers
export function getTodayKey(): string {
  return new Date().toISOString().split("T")[0];
}

export function getBattleBalance(day: BattleDayData): number {
  return day.good - day.bad;
}

export function getBattleRatio(day: BattleDayData): number {
  const total = day.good + day.bad;
  if (total === 0) return 0.5;
  return day.good / total;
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

export function isBattleCooldownActive(habit: Habit): boolean {
  if (!habit.battle_cooldown_end) return false;
  return Date.now() < habit.battle_cooldown_end;
}

export function getCooldownRemaining(habit: Habit): number {
  if (!habit.battle_cooldown_end) return 0;
  return Math.max(0, habit.battle_cooldown_end - Date.now());
}

export function formatCooldown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function calculateBattleStreak(history: Record<string, BattleDayData>): number {
  let streak = 0;
  const today = new Date();

  for (let i = 0; i < 365; i++) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const key = d.toISOString().split("T")[0];
    const day = history[key];

    if (!day || (day.good + day.bad === 0)) {
      if (i === 0) continue; // today can be empty
      if (i <= 1) continue; // yesterday can be empty
      break;
    }

    const balance = day.good - day.bad;
    if (balance <= 0) break;
    streak++;
  }

  return streak;
}

// Daily reset logic (#16)
export function resetBattleDayIfNeeded(habit: Habit): Habit {
  const today = new Date().toISOString().split("T")[0];
  const entries = habit.battle_today.entries;
  if (entries.length === 0) return habit;

  const lastEntry = entries[entries.length - 1];
  const lastDate = new Date(lastEntry.timestamp).toISOString().split("T")[0];

  if (lastDate !== today) {
    const newHistory = { ...habit.battle_history, [lastDate]: habit.battle_today };
    return {
      ...habit,
      battle_history: newHistory,
      battle_today: emptyBattleDay(),
    };
  }

  return habit;
}

// Empty battle day
function emptyBattleDay(): BattleDayData {
  return { good: 0, bad: 0, entries: [] };
}

// Default habit factory
function makeDefaultHabit(overrides: Partial<Habit> & { name: string; icon: string; color: string }): Habit {
  return {
    id: genId(),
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
    ...overrides,
  };
}

export const defaultHabits: Habit[] = [
  makeDefaultHabit({
    name: "Sporten",
    icon: "\u{1F3CB}",
    color: "#6c63ff",
    streak: 12,
    weekly: [true, true, false, true, false, false, false],
    goal: 4,
    scheduled_time: "08:00",
    milestones_reached: [7],
    streak_history: [3, 7, 5, 10, 14, 8, 2, 6],
    personal_record: 14,
    category: "sport",
  }),
  makeDefaultHabit({
    name: "Lezen",
    icon: "\u{1F4DA}",
    color: "#ff6584",
    streak: 5,
    weekly: [true, true, true, true, true, false, false],
    goal: 5,
    reminder_time: "21:00",
    streak_history: [2, 4, 3, 7, 1],
    personal_record: 7,
    category: "mentaal",
  }),
  makeDefaultHabit({
    name: "Meditatie",
    icon: "\u{1F9D8}",
    color: "#43e97b",
    streak: 3,
    weekly: [false, true, false, true, false, false, false],
    goal: 3,
    scheduled_time: "07:00",
    streak_history: [1, 2, 5],
    personal_record: 5,
    category: "mentaal",
  }),
  makeDefaultHabit({
    name: "Water drinken",
    icon: "\u{1F4A7}",
    color: "#00b4d8",
    streak: 8,
    weekly: [true, true, true, true, true, false, false],
    goal: 7,
    reminder_time: "10:00",
    milestones_reached: [7],
    streak_history: [4, 7, 3, 6, 10, 2],
    personal_record: 10,
    category: "gezondheid",
  }),
  // Battle mode habits (from HabitBattle concept)
  makeDefaultHabit({
    name: "Goede houding",
    icon: "\u{1F9D1}\u{200D}\u{1F4BB}",
    color: "#a855f7",
    battle_mode: true,
    battle_question: "Zit of sta je rechtop?",
    battle_cooldown_minutes: 15,
    battle_today: { good: 5, bad: 2, entries: [] },
    battle_history: {
      [new Date(Date.now() - 86400000).toISOString().split("T")[0]]: { good: 6, bad: 3, entries: [] },
      [new Date(Date.now() - 172800000).toISOString().split("T")[0]]: { good: 4, bad: 4, entries: [] },
    },
    streak: 2,
    category: "gezondheid",
  }),
  makeDefaultHabit({
    name: "Focus",
    icon: "\u{1F3AF}",
    color: "#f97316",
    battle_mode: true,
    battle_question: "Ben je gefocust op je taak?",
    battle_cooldown_minutes: 10,
    battle_today: { good: 3, bad: 1, entries: [] },
    battle_history: {
      [new Date(Date.now() - 86400000).toISOString().split("T")[0]]: { good: 7, bad: 2, entries: [] },
    },
    streak: 3,
    category: "productiviteit",
  }),
];

// Battle presets (from HabitBattle's 50 presets)
export const BATTLE_PRESETS: BattlePreset[] = [
  // Lichaamshouding
  { category: "Lichaamshouding", name: "Goede houding", question: "Zit of sta je rechtop?", icon: "\u{1F9D1}\u{200D}\u{1F4BB}" },
  { category: "Lichaamshouding", name: "Schouders ontspannen", question: "Zijn je schouders ontspannen?", icon: "\u{1F9D8}" },
  { category: "Lichaamshouding", name: "Kaak ontspannen", question: "Is je kaak ontspannen?", icon: "\u{1F610}" },
  { category: "Lichaamshouding", name: "Rechte rug", question: "Is je rug recht?", icon: "\u{1F9B4}" },
  // Ademhaling
  { category: "Ademhaling", name: "Diep ademen", question: "Adem je diep en rustig?", icon: "\u{1F32C}" },
  { category: "Ademhaling", name: "Bewust ademen", question: "Ben je bewust van je ademhaling?", icon: "\u{1F4A8}" },
  { category: "Ademhaling", name: "Ontspannen gezicht", question: "Is je gezicht ontspannen?", icon: "\u{1F60C}" },
  // Focus
  { category: "Focus", name: "Bij de taak blijven", question: "Ben je gefocust op je huidige taak?", icon: "\u{1F3AF}" },
  { category: "Focus", name: "Geen afleiding", question: "Laat je je niet afleiden?", icon: "\u{1F6AB}" },
  { category: "Focus", name: "Telefoon weg", question: "Is je telefoon uit zicht?", icon: "\u{1F4F5}" },
  { category: "Focus", name: "Geen social media", question: "Zit je niet op social media?", icon: "\u{1F4F1}" },
  { category: "Focus", name: "Single-tasking", question: "Doe je maar \u00e9\u00e9n ding tegelijk?", icon: "\u{1F4CB}" },
  // Mentaal
  { category: "Mentaal", name: "Positief denken", question: "Zijn je gedachten positief?", icon: "\u{2728}" },
  { category: "Mentaal", name: "In het nu", question: "Ben je in het moment?", icon: "\u{1F54A}" },
  { category: "Mentaal", name: "Geen piekeren", question: "Pieker je niet?", icon: "\u{1F9E0}" },
  { category: "Mentaal", name: "Aardig voor jezelf", question: "Ben je aardig voor jezelf?", icon: "\u{2764}" },
  // Gezondheid
  { category: "Gezondheid", name: "Water drinken", question: "Heb je recent water gedronken?", icon: "\u{1F4A7}" },
  { category: "Gezondheid", name: "Pauze nemen", question: "Neem je genoeg pauzes?", icon: "\u{2615}" },
  { category: "Gezondheid", name: "Ogen rusten", question: "Gun je je ogen rust van schermen?", icon: "\u{1F441}" },
  { category: "Gezondheid", name: "Bewegen", question: "Heb je recent bewogen?", icon: "\u{1F6B6}" },
  // Sociaal
  { category: "Sociaal", name: "Actief luisteren", question: "Luister je echt naar anderen?", icon: "\u{1F442}" },
  { category: "Sociaal", name: "Geduld", question: "Ben je geduldig?", icon: "\u{1F54B}" },
];

export const habitIcons = [
  "\u{1F3CB}", "\u{1F4DA}", "\u{1F9D8}", "\u{1F4A7}", "\u{1F938}",
  "\u{1F3B5}", "\u{1F34E}", "\u{1F4DD}", "\u{1F6B6}", "\u{1F3AF}",
  "\u{1F4BB}", "\u{1F373}", "\u{1F31E}", "\u{1F4A4}", "\u{1F9F9}",
  "\u{1F3A8}", "\u{1F4F8}", "\u{1F30D}", "\u{2764}", "\u{1F48A}",
];

export const habitColors = [
  "#6c63ff", "#ff6584", "#43e97b", "#00b4d8", "#ffd93d",
  "#f97316", "#a855f7", "#ec4899", "#ef4444", "#10b981",
];
