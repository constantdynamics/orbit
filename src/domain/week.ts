// Pure helpers for the week planner ("De week van"). No React/runtime state.
import { makeId } from "./ids";
import { timeToMinutes } from "./time";
import type { WeekBlock } from "./types";

export const MONTHS_SHORT = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

export function makeBlock(p: Partial<WeekBlock> & { title: string; categoryId: string }): WeekBlock {
  return {
    id: p.id ?? makeId("blk"),
    day: p.day ?? 0,
    start: p.start ?? "09:00",
    end: p.end ?? "10:00",
    title: p.title,
    categoryId: p.categoryId,
    icon: p.icon ?? "",
    color: p.color ?? null,
    allDay: p.allDay ?? false,
    recurring: p.recurring ?? true,
    demo: p.demo ?? false,
  };
}

// Total scheduled hours/week for a category (all-day blocks excluded — they have no duration).
export function categoryHours(blocks: WeekBlock[], categoryId: string): number {
  return blocks
    .filter((b) => b.categoryId === categoryId && !b.allDay)
    .reduce((sum, b) => sum + Math.max(0, timeToMinutes(b.end) - timeToMinutes(b.start)) / 60, 0);
}

// Day indices (ma=0..zo=6) on which a category has an all-day block.
export function categoryAllDayDays(blocks: WeekBlock[], categoryId: string): number[] {
  return Array.from(
    new Set(blocks.filter((b) => b.categoryId === categoryId && b.allDay).map((b) => b.day)),
  ).sort((a, b) => a - b);
}

// Dutch decimal: drop trailing .0, otherwise one decimal with a comma ("6,5").
export function formatHours(h: number): string {
  const rounded = Math.round(h * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(".", ",");
}

// ISO-8601 week number.
export function isoWeek(input: Date): number {
  const date = new Date(Date.UTC(input.getFullYear(), input.getMonth(), input.getDate()));
  const dayNum = (date.getUTCDay() + 6) % 7; // Mon=0
  date.setUTCDate(date.getUTCDate() - dayNum + 3); // nearest Thursday
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  const firstDayNum = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNum + 3);
  return 1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
}

// Monday (00:00) of the week `offset` weeks away from `now`.
export function mondayOf(offset: number, now: Date = new Date()): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  const dayNum = (d.getDay() + 6) % 7; // Mon=0
  d.setDate(d.getDate() - dayNum + offset * 7);
  return d;
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

// "8 – 12 jun 2026" (or "30 jun – 4 jul 2026" across a month boundary).
export function rangeLabel(start: Date, end: Date): string {
  const sameMonth = start.getMonth() === end.getMonth();
  const left = sameMonth ? `${start.getDate()}` : `${start.getDate()} ${MONTHS_SHORT[start.getMonth()]}`;
  const right = `${end.getDate()} ${MONTHS_SHORT[end.getMonth()]} ${end.getFullYear()}`;
  return `${left} – ${right}`;
}

// "#rrggbb" → "rgba(r,g,b,a)". Falls back to the input for non-hex colors.
export function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
