export type Habit = {
  name: string;
  icon: string;
  color: string;
  streak: number;
  weekly: boolean[];
  goal: number;
};

export const defaultHabits: Habit[] = [
  {
    name: "Sporten",
    icon: "\u{1F3CB}",
    color: "#6c63ff",
    streak: 12,
    weekly: [true, true, false, true, false, false, false],
    goal: 4,
  },
  {
    name: "Lezen",
    icon: "\u{1F4DA}",
    color: "#ff6584",
    streak: 5,
    weekly: [true, true, true, true, true, false, false],
    goal: 5,
  },
  {
    name: "Meditatie",
    icon: "\u{1F9D8}",
    color: "#43e97b",
    streak: 3,
    weekly: [false, true, false, true, false, false, false],
    goal: 3,
  },
  {
    name: "Water drinken",
    icon: "\u{1F4A7}",
    color: "#00b4d8",
    streak: 8,
    weekly: [true, true, true, true, true, false, false],
    goal: 7,
  },
];
