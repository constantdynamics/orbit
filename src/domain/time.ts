import type { TimeOfDay } from "./types";

export const DAY_NAMES = ["Maandag", "Dinsdag", "Woensdag", "Donderdag", "Vrijdag", "Zaterdag", "Zondag"];
export const DAY_NAMES_SHORT = ["Ma", "Di", "Wo", "Do", "Vr", "Za", "Zo"];

export function timeToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesToTime(min: number): string {
  const norm = ((Math.round(min) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function deriveTimeOfDay(now: Date): TimeOfDay {
  const h = now.getHours();
  if (h < 6) return "nacht";
  if (h < 12) return "ochtend";
  if (h < 17) return "middag";
  if (h < 22) return "avond";
  return "nacht";
}

export function greeting(now: Date): string {
  const tod = deriveTimeOfDay(now);
  if (tod === "ochtend") return "Goedemorgen";
  if (tod === "middag") return "Goedemiddag";
  if (tod === "avond") return "Goedenavond";
  return "Hoi";
}

// Monday-based weekday index: 0=ma .. 6=zo (matches planning arrays).
export function dayIndexMonday(now: Date): number {
  return (now.getDay() + 6) % 7;
}

// Local-time date key ("YYYY-MM-DD"). Not toISOString(): that is UTC, which
// would roll the day over at 01:00/02:00 Dutch time instead of midnight.
export function todayKey(now: Date = new Date()): string {
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${m}-${d}`;
}

export function daysSince(iso: string | null, now: Date): number {
  if (!iso) return Infinity;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return Infinity;
  return Math.max(0, Math.floor((now.getTime() - then) / 86_400_000));
}

// Minutes from `now` until "HH:mm" today (negative if already passed).
export function minutesUntil(time: string, now: Date): number {
  const target = timeToMinutes(time);
  const cur = now.getHours() * 60 + now.getMinutes();
  return target - cur;
}

export function formatRelativeDeadline(iso: string | null, now: Date): string | null {
  if (!iso) return null;
  const d = daysCalendar(iso, now);
  if (d < 0) return "over tijd";
  if (d === 0) return "vandaag";
  if (d === 1) return "morgen";
  return `over ${d} dagen`;
}

// Calendar-day difference (ignores time-of-day): target date - today.
export function daysCalendar(iso: string, now: Date): number {
  const a = new Date(iso);
  a.setHours(0, 0, 0, 0);
  const b = new Date(now);
  b.setHours(0, 0, 0, 0);
  return Math.round((a.getTime() - b.getTime()) / 86_400_000);
}
