import { makeId } from "../ids";
import { minutesToTime, timeToMinutes } from "../time";
import type { ActivityType, DaySlot, PlannedActivity, PrepStep } from "../types";

export const activityOptions: { type: ActivityType; label: string; icon: string; defaultDuration: number }[] = [
  { type: "hardlopen", label: "Hardlopen", icon: "🏃", defaultDuration: 45 },
  { type: "gym", label: "Gym / Krachttraining", icon: "🏋️", defaultDuration: 75 },
  { type: "zwemmen", label: "Zwemmen", icon: "🏊", defaultDuration: 60 },
  { type: "fietsen", label: "Fietsen", icon: "🚴", defaultDuration: 60 },
  { type: "yoga", label: "Yoga", icon: "🧘", defaultDuration: 60 },
  { type: "voetbal", label: "Voetbal", icon: "⚽", defaultDuration: 90 },
  { type: "tennis", label: "Tennis", icon: "🎾", defaultDuration: 60 },
  { type: "wandelen", label: "Wandelen", icon: "🚶", defaultDuration: 45 },
  { type: "groepsles", label: "Groepsles", icon: "👯", defaultDuration: 60 },
  { type: "anders", label: "Anders…", icon: "🎯", defaultDuration: 60 },
];

export const slotTimes: Record<DaySlot, string> = { ochtend: "08:00", middag: "14:00", avond: "19:00" };
export const slotLabels: Record<DaySlot, string> = { ochtend: "Ochtend", middag: "Middag", avond: "Avond" };

export function getActivityLabel(type: ActivityType, customName?: string): string {
  if (type === "anders" && customName) return customName;
  return activityOptions.find((a) => a.type === type)?.label || type;
}
export function getActivityIcon(type: ActivityType): string {
  return activityOptions.find((a) => a.type === type)?.icon || "🎯";
}

const PREP_TEMPLATES: Record<ActivityType, Array<Omit<PrepStep, "id" | "done">>> = {
  hardlopen: [
    { label: "Hardloopkleding klaarleggen", offsetMinutes: 120, duration: 5 },
    { label: "Hardloopschoenen checken", offsetMinutes: 120, duration: 2 },
    { label: "Route/afstand bepalen", offsetMinutes: 60, duration: 5 },
    { label: "Waterfles vullen", offsetMinutes: 20, duration: 2 },
    { label: "Warming-up stretchen", offsetMinutes: 10, duration: 5 },
  ],
  gym: [
    { label: "Gymtas inpakken (kleding, handdoek, bidon)", offsetMinutes: 180, duration: 10 },
    { label: "Workout plan bepalen (welke spiergroepen)", offsetMinutes: 120, duration: 10 },
    { label: "Pre-workout snack (banaan/shake)", offsetMinutes: 45, duration: 5 },
    { label: "Vertrekken naar gym", offsetMinutes: 25, duration: 15 },
    { label: "Warming-up op cardio", offsetMinutes: 5, duration: 10 },
  ],
  zwemmen: [
    { label: "Zwemtas inpakken (badkleding, handdoek, bril)", offsetMinutes: 180, duration: 10 },
    { label: "Shampoo/douchegel checken", offsetMinutes: 180, duration: 2 },
    { label: "Zwemkaart/abonnement checken", offsetMinutes: 60, duration: 2 },
    { label: "Vertrekken naar zwembad", offsetMinutes: 30, duration: 15 },
  ],
  fietsen: [
    { label: "Fietskleding klaarleggen", offsetMinutes: 120, duration: 5 },
    { label: "Banden checken / oppompen", offsetMinutes: 120, duration: 10 },
    { label: "Route plannen", offsetMinutes: 60, duration: 10 },
    { label: "Bidons vullen", offsetMinutes: 20, duration: 3 },
    { label: "Helm en handschoenen pakken", offsetMinutes: 15, duration: 2 },
  ],
  yoga: [
    { label: "Comfortabele kleding klaarleggen", offsetMinutes: 60, duration: 3 },
    { label: "Yogamat klaarleggen", offsetMinutes: 30, duration: 2 },
    { label: "Ruimte vrijmaken en rustig maken", offsetMinutes: 15, duration: 5 },
  ],
  voetbal: [
    { label: "Voetbaltas inpakken (tenue, scheenbeschermers, schoenen)", offsetMinutes: 180, duration: 10 },
    { label: "Bidon vullen", offsetMinutes: 60, duration: 2 },
    { label: "Vertrekken naar veld", offsetMinutes: 35, duration: 20 },
    { label: "Omkleden en warming-up", offsetMinutes: 15, duration: 15 },
  ],
  tennis: [
    { label: "Tennistas inpakken (racket, ballen, kleding)", offsetMinutes: 120, duration: 10 },
    { label: "Baan gereserveerd? Checken", offsetMinutes: 120, duration: 2 },
    { label: "Vertrekken naar tennisbaan", offsetMinutes: 30, duration: 15 },
  ],
  wandelen: [
    { label: "Comfortabele schoenen en kleding pakken", offsetMinutes: 30, duration: 5 },
    { label: "Water meenemen", offsetMinutes: 15, duration: 2 },
    { label: "Weer checken", offsetMinutes: 60, duration: 2 },
  ],
  groepsles: [
    { label: "Sporttas inpakken (kleding, handdoek, bidon)", offsetMinutes: 120, duration: 10 },
    { label: "Les geboekt? Checken", offsetMinutes: 180, duration: 2 },
    { label: "Vertrekken naar sportschool", offsetMinutes: 25, duration: 15 },
  ],
  anders: [
    { label: "Benodigdheden klaarleggen", offsetMinutes: 60, duration: 10 },
    { label: "Kleding klaarzetten", offsetMinutes: 60, duration: 5 },
  ],
};

export function generatePrepSteps(activity: ActivityType): PrepStep[] {
  const steps: PrepStep[] = [
    // Universal: finish eating well before activity
    { id: makeId("prep"), label: "Uiterlijk klaar met eten", offsetMinutes: 90, duration: 30, done: false },
    ...PREP_TEMPLATES[activity].map((s) => ({ ...s, id: makeId("prep"), done: false })),
  ];
  return steps.sort((a, b) => b.offsetMinutes - a.offsetMinutes);
}

export function formatPrepTime(activityStartTime: string, offsetMinutes: number): string {
  return minutesToTime(timeToMinutes(activityStartTime) - offsetMinutes);
}

// Returns the set of activity ids that overlap with another on the same day.
export function detectConflicts(activities: PlannedActivity[]): Set<string> {
  const conflicts = new Set<string>();
  for (let i = 0; i < activities.length; i++) {
    for (let j = i + 1; j < activities.length; j++) {
      const a = activities[i];
      const b = activities[j];
      if (a.dayIndex !== b.dayIndex) continue;
      const aStart = timeToMinutes(a.startTime);
      const bStart = timeToMinutes(b.startTime);
      if (aStart < bStart + b.durationMinutes && bStart < aStart + a.durationMinutes) {
        conflicts.add(a.id);
        conflicts.add(b.id);
      }
    }
  }
  return conflicts;
}
