// "Begint over 25 min": the countdown before a timed task or appointment. Pure.
import { at } from "./dates";
import type { CountdownPrefs, DateKey, HHMM } from "./types";

/** "straks": far away (accent); "bijna": ≤ 15 min (warning); "nu": ≤ 5 min (danger). */
export type CountdownStage = "straks" | "bijna" | "nu";

export type Countdown = {
  /** Whole minutes until the start, rounded up (0 = starts within the minute). */
  minutes: number;
  label: string;
  /** 0 at the edge of the window … 1 at the start. */
  heat: number;
  stage: CountdownStage;
};

export const NEAR_MIN = 15;
export const NOW_MIN = 5;

/** "25 min", "1 u 20 min", "2 uur". */
export function minutesLabel(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} u ${m} min` : `${h} uur`;
}

/**
 * The countdown for something starting at `startMs`, or null when it already started or
 * starts more than `windowMin` minutes from now.
 */
export function countdown(startMs: number, nowMs: number, windowMin: number): Countdown | null {
  const left = startMs - nowMs;
  if (!Number.isFinite(left) || left <= 0) return null;
  const minutes = left < 60_000 ? 0 : Math.ceil(left / 60_000);
  const window = Math.max(1, windowMin);
  if (minutes > window) return null;
  const heat = Math.max(0, Math.min(1, 1 - minutes / window));
  const stage: CountdownStage = minutes <= NOW_MIN ? "nu" : minutes <= NEAR_MIN ? "bijna" : "straks";
  const label = minutes === 0 ? "begint nu" : `begint over ${minutesLabel(minutes)}`;
  return { minutes, label, heat, stage };
}

/**
 * The colour of a countdown, shifting from the accent through amber (15 min) to red (start):
 * a CSS color-mix over the theme tokens, so it follows every palette.
 */
export function countdownColor(minutes: number, windowMin: number): string {
  const window = Math.max(NEAR_MIN + 1, windowMin);
  if (minutes >= NEAR_MIN) {
    const t = Math.max(0, Math.min(1, (window - minutes) / (window - NEAR_MIN)));
    return `color-mix(in oklab, var(--warning) ${Math.round(t * 100)}%, var(--accent))`;
  }
  const t = Math.max(0, Math.min(1, (NEAR_MIN - minutes) / NEAR_MIN));
  return `color-mix(in oklab, var(--danger) ${Math.round(t * 100)}%, var(--warning))`;
}

/** Countdown of a task/appointment at `date` `time` with the user's settings (null when hidden). */
export function countdownAt(date: DateKey | null, time: HHMM | null, nowMs: number, prefs: CountdownPrefs): Countdown | null {
  if (!prefs.show || !date || !time) return null;
  return countdown(at(date, time), nowMs, prefs.windowMin);
}

/** When the "zo meteen" notification fires, or null when it would fire before `nowMs`. */
export function soonAt(startMs: number, nowMs: number, leadMin: number): number | null {
  const ms = startMs - Math.max(1, leadMin) * 60_000;
  return ms > nowMs ? ms : null;
}
