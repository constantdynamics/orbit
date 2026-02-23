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

  // Collect unique streak values (including current)
  const allValues = new Set<number>();
  history.forEach((v) => allValues.add(v));
  allValues.add(habit.streak);

  // Sort descending (best first)
  const sorted = Array.from(allValues).sort((a, b) => b - a);

  // Take top 10
  const topValues = sorted.slice(0, 10);
  const pr = topValues[0];

  const positions: RacePosition[] = topValues.map((value, i) => ({
    value,
    label: value === habit.streak ? "Nu" : `${value}d`,
    isPersonalRecord: value === pr,
    isCurrent: value === habit.streak,
  }));

  // Find where the current streak sits
  const currentIdx = topValues.indexOf(habit.streak);
  const currentPosition = currentIdx >= 0 ? currentIdx + 1 : topValues.length + 1;

  // Next target = position directly above current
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

export const defaultHabits: Habit[] = [
  {
    id: genId(),
    name: "Sporten",
    icon: "\u{1F3CB}",
    color: "#6c63ff",
    streak: 12,
    weekly: [true, true, false, true, false, false, false],
    goal: 4,
    archived: false,
    reminder_time: null,
    scheduled_time: "08:00",
    streak_freezes: 3,
    milestones_reached: [7],
    streak_history: [3, 7, 5, 10, 14, 8, 2, 6],
    personal_record: 14,
  },
  {
    id: genId(),
    name: "Lezen",
    icon: "\u{1F4DA}",
    color: "#ff6584",
    streak: 5,
    weekly: [true, true, true, true, true, false, false],
    goal: 5,
    archived: false,
    reminder_time: "21:00",
    scheduled_time: null,
    streak_freezes: 3,
    milestones_reached: [],
    streak_history: [2, 4, 3, 7, 1],
    personal_record: 7,
  },
  {
    id: genId(),
    name: "Meditatie",
    icon: "\u{1F9D8}",
    color: "#43e97b",
    streak: 3,
    weekly: [false, true, false, true, false, false, false],
    goal: 3,
    archived: false,
    reminder_time: null,
    scheduled_time: "07:00",
    streak_freezes: 3,
    milestones_reached: [],
    streak_history: [1, 2, 5],
    personal_record: 5,
  },
  {
    id: genId(),
    name: "Water drinken",
    icon: "\u{1F4A7}",
    color: "#00b4d8",
    streak: 8,
    weekly: [true, true, true, true, true, false, false],
    goal: 7,
    archived: false,
    reminder_time: "10:00",
    scheduled_time: null,
    streak_freezes: 3,
    milestones_reached: [7],
    streak_history: [4, 7, 3, 6, 10, 2],
    personal_record: 10,
  },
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
