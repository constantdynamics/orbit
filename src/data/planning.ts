export type ActivityType =
  | "hardlopen"
  | "gym"
  | "zwemmen"
  | "fietsen"
  | "yoga"
  | "voetbal"
  | "tennis"
  | "wandelen"
  | "groepsles"
  | "anders";

export type DaySlot = "ochtend" | "middag" | "avond";

export type PrepStep = {
  id: string;
  label: string;
  offsetMinutes: number; // minutes before activity
  duration: number; // how long this step takes
  done: boolean;
};

export type PlannedActivity = {
  id: string;
  activity: ActivityType;
  customName?: string;
  day: string; // "maandag" etc
  dayIndex: number; // 0=ma .. 6=zo
  slot: DaySlot;
  startTime: string; // "19:00"
  durationMinutes: number;
  prepSteps: PrepStep[];
  notes: string;
};

export type WeekPlan = {
  id: string;
  weekLabel: string;
  activities: PlannedActivity[];
  createdAt: string;
};

export const activityOptions: { type: ActivityType; label: string; icon: string; defaultDuration: number }[] = [
  { type: "hardlopen", label: "Hardlopen", icon: "\u{1F3C3}", defaultDuration: 45 },
  { type: "gym", label: "Gym / Krachttraining", icon: "\u{1F3CB}", defaultDuration: 75 },
  { type: "zwemmen", label: "Zwemmen", icon: "\u{1F3CA}", defaultDuration: 60 },
  { type: "fietsen", label: "Fietsen", icon: "\u{1F6B4}", defaultDuration: 60 },
  { type: "yoga", label: "Yoga", icon: "\u{1F9D8}", defaultDuration: 60 },
  { type: "voetbal", label: "Voetbal", icon: "\u26BD", defaultDuration: 90 },
  { type: "tennis", label: "Tennis", icon: "\u{1F3BE}", defaultDuration: 60 },
  { type: "wandelen", label: "Wandelen", icon: "\u{1F6B6}", defaultDuration: 45 },
  { type: "groepsles", label: "Groepsles", icon: "\u{1F46F}", defaultDuration: 60 },
  { type: "anders", label: "Anders...", icon: "\u{1F3AF}", defaultDuration: 60 },
];

export const dayNames = ["Maandag", "Dinsdag", "Woensdag", "Donderdag", "Vrijdag", "Zaterdag", "Zondag"];
export const dayNamesShort = ["Ma", "Di", "Wo", "Do", "Vr", "Za", "Zo"];

export const slotTimes: Record<DaySlot, string> = {
  ochtend: "08:00",
  middag: "14:00",
  avond: "19:00",
};

export const slotLabels: Record<DaySlot, string> = {
  ochtend: "Ochtend",
  middag: "Middag",
  avond: "Avond",
};

let _planId = 0;
export function genPlanId() {
  return `plan-${++_planId}-${Date.now()}`;
}

export function generatePrepSteps(activity: ActivityType, startTime: string, customName?: string): PrepStep[] {
  const steps: PrepStep[] = [];
  let id = 0;
  const mkId = () => `prep-${++id}-${Date.now()}`;

  // Universal: eat at least 1.5h before sport
  steps.push({
    id: mkId(),
    label: "Uiterlijk klaar met eten",
    offsetMinutes: 90,
    duration: 30,
    done: false,
  });

  switch (activity) {
    case "hardlopen":
      steps.push(
        { id: mkId(), label: "Hardloopkleding klaarleggen", offsetMinutes: 120, duration: 5, done: false },
        { id: mkId(), label: "Hardloopschoenen checken", offsetMinutes: 120, duration: 2, done: false },
        { id: mkId(), label: "Route/afstand bepalen", offsetMinutes: 60, duration: 5, done: false },
        { id: mkId(), label: "Waterfles vullen", offsetMinutes: 20, duration: 2, done: false },
        { id: mkId(), label: "Warming-up stretchen", offsetMinutes: 10, duration: 5, done: false },
      );
      break;

    case "gym":
      steps.push(
        { id: mkId(), label: "Gymtas inpakken (kleding, handdoek, bidon)", offsetMinutes: 180, duration: 10, done: false },
        { id: mkId(), label: "Workout plan bepalen (welke spiergroepen)", offsetMinutes: 120, duration: 10, done: false },
        { id: mkId(), label: "Pre-workout snack (banaan/shake)", offsetMinutes: 45, duration: 5, done: false },
        { id: mkId(), label: "Vertrekken naar gym", offsetMinutes: 25, duration: 15, done: false },
        { id: mkId(), label: "Warming-up op cardio", offsetMinutes: 5, duration: 10, done: false },
      );
      break;

    case "zwemmen":
      steps.push(
        { id: mkId(), label: "Zwemtas inpakken (badkleding, handdoek, bril, badslippers)", offsetMinutes: 180, duration: 10, done: false },
        { id: mkId(), label: "Shampoo/douchegel checken", offsetMinutes: 180, duration: 2, done: false },
        { id: mkId(), label: "Zwemkaart/abonnement checken", offsetMinutes: 60, duration: 2, done: false },
        { id: mkId(), label: "Vertrekken naar zwembad", offsetMinutes: 30, duration: 15, done: false },
      );
      break;

    case "fietsen":
      steps.push(
        { id: mkId(), label: "Fietskleding klaarleggen", offsetMinutes: 120, duration: 5, done: false },
        { id: mkId(), label: "Banden checken / oppompen", offsetMinutes: 120, duration: 10, done: false },
        { id: mkId(), label: "Route plannen", offsetMinutes: 60, duration: 10, done: false },
        { id: mkId(), label: "Bidons vullen", offsetMinutes: 20, duration: 3, done: false },
        { id: mkId(), label: "Helm en handschoenen pakken", offsetMinutes: 15, duration: 2, done: false },
      );
      break;

    case "yoga":
      steps.push(
        { id: mkId(), label: "Comfortabele kleding klaarleggen", offsetMinutes: 60, duration: 3, done: false },
        { id: mkId(), label: "Yogamat klaarleggen", offsetMinutes: 30, duration: 2, done: false },
        { id: mkId(), label: "Ruimte vrijmaken en rustig maken", offsetMinutes: 15, duration: 5, done: false },
      );
      break;

    case "voetbal":
      steps.push(
        { id: mkId(), label: "Voetbaltas inpakken (tenue, scheenbeschermers, schoenen)", offsetMinutes: 180, duration: 10, done: false },
        { id: mkId(), label: "Bidon vullen", offsetMinutes: 60, duration: 2, done: false },
        { id: mkId(), label: "Vertrekken naar veld", offsetMinutes: 35, duration: 20, done: false },
        { id: mkId(), label: "Omkleding en warming-up", offsetMinutes: 15, duration: 15, done: false },
      );
      break;

    case "tennis":
      steps.push(
        { id: mkId(), label: "Tennistas inpakken (racket, ballen, kleding)", offsetMinutes: 120, duration: 10, done: false },
        { id: mkId(), label: "Baan gereserveerd? Checken", offsetMinutes: 120, duration: 2, done: false },
        { id: mkId(), label: "Vertrekken naar tennisbaan", offsetMinutes: 30, duration: 15, done: false },
      );
      break;

    case "wandelen":
      steps.push(
        { id: mkId(), label: "Comfortabele schoenen en kleding pakken", offsetMinutes: 30, duration: 5, done: false },
        { id: mkId(), label: "Water meenemen", offsetMinutes: 15, duration: 2, done: false },
        { id: mkId(), label: "Weer checken", offsetMinutes: 60, duration: 2, done: false },
      );
      break;

    case "groepsles":
      steps.push(
        { id: mkId(), label: "Sporttas inpakken (kleding, handdoek, bidon)", offsetMinutes: 120, duration: 10, done: false },
        { id: mkId(), label: "Les geboekt? Checken", offsetMinutes: 180, duration: 2, done: false },
        { id: mkId(), label: "Vertrekken naar sportschool", offsetMinutes: 25, duration: 15, done: false },
      );
      break;

    default:
      steps.push(
        { id: mkId(), label: "Benodigdheden klaarleggen", offsetMinutes: 60, duration: 10, done: false },
        { id: mkId(), label: "Kleding klaarzetten", offsetMinutes: 60, duration: 5, done: false },
      );
      break;
  }

  // Sort by offsetMinutes descending (earliest prep first)
  steps.sort((a, b) => b.offsetMinutes - a.offsetMinutes);

  return steps;
}

export function formatPrepTime(activityStartTime: string, offsetMinutes: number): string {
  const [h, m] = activityStartTime.split(":").map(Number);
  const totalMin = h * 60 + m - offsetMinutes;
  const hh = Math.floor(((totalMin % 1440) + 1440) % 1440 / 60);
  const mm = ((totalMin % 1440) + 1440) % 1440 % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function getActivityLabel(type: ActivityType): string {
  return activityOptions.find((a) => a.type === type)?.label || type;
}

export function getActivityIcon(type: ActivityType): string {
  return activityOptions.find((a) => a.type === type)?.icon || "\u{1F3AF}";
}
