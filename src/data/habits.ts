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
};

export const MILESTONE_THRESHOLDS = [7, 14, 30, 60, 100, 200, 365];

let _id = 0;
function genId() {
  return `habit-${++_id}-${Date.now()}`;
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
