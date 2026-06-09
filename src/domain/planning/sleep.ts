import { minutesToTime, timeToMinutes } from "../time";

export type WindDownStep = { time: string; label: string; icon: string; offsetMinutes: number };

export type WindDownPlan = {
  wake: string;
  sleepStart: string;
  sleepDurationMin: number;
  steps: WindDownStep[];
};

export type WindDownInput = {
  wakeTime?: string; // "07:00"
  morningActivityStart?: string; // alternative anchor (e.g. 06:00 run)
  sleepDurationMin?: number; // default 480 (8h)
  windDownMin?: number; // earliest wind-down step, default 60
};

// Deterministic backwards plan: anchor (wake/activity) → sleepStart → wind-down steps.
export function planWindDown(input: WindDownInput = {}): WindDownPlan {
  const sleepDurationMin = input.sleepDurationMin ?? 480;
  const windDownMin = input.windDownMin ?? 60;
  const anchor = input.morningActivityStart ?? input.wakeTime ?? "07:00";
  const anchorMin = timeToMinutes(anchor);
  const sleepStartMin = anchorMin - sleepDurationMin;

  const template: Array<{ offset: number; label: string; icon: string }> = [
    { offset: Math.max(windDownMin, 60), label: "Telefoon en schermen weg", icon: "📵" },
    { offset: 45, label: "Lichten dimmen", icon: "💡" },
    { offset: 30, label: "Lezen of rustig worden", icon: "📖" },
    { offset: 10, label: "Naar bed", icon: "🛏️" },
    { offset: 0, label: "Slapen", icon: "😴" },
  ];

  const steps: WindDownStep[] = template
    .filter((s, i, arr) => arr.findIndex((x) => x.offset === s.offset) === i)
    .sort((a, b) => b.offset - a.offset)
    .map((s) => ({
      time: minutesToTime(sleepStartMin - s.offset),
      label: s.label,
      icon: s.icon,
      offsetMinutes: s.offset,
    }));

  steps.push({ time: minutesToTime(anchorMin), label: "Opstaan", icon: "⏰", offsetMinutes: -sleepDurationMin });

  return {
    wake: minutesToTime(anchorMin),
    sleepStart: minutesToTime(sleepStartMin),
    sleepDurationMin,
    steps,
  };
}
