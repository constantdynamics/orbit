// Local-calendar date & time helpers. All DateKeys are local ("YYYY-MM-DD");
// day arithmetic goes through UTC so DST transitions never shift a date.
import type { DateKey, HHMM, WeekKey, Weekday } from "./types";

export const DAY_NAMES = ["maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag"] as const;
export const DAY_SHORT = ["ma", "di", "wo", "do", "vr", "za", "zo"] as const;
export const MONTH_NAMES = [
  "januari", "februari", "maart", "april", "mei", "juni",
  "juli", "augustus", "september", "oktober", "november", "december",
] as const;
export const MONTH_SHORT = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"] as const;

const pad = (n: number) => String(n).padStart(2, "0");

export function dateKey(d: Date): DateKey {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayKey(now: Date = new Date()): DateKey {
  return dateKey(now);
}

export function isDateKey(s: unknown): s is DateKey {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export function isHHMM(s: unknown): s is HHMM {
  return typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

function parts(k: DateKey): [number, number, number] {
  const [y, m, d] = k.split("-").map(Number);
  return [y, m, d];
}

/** Local midnight of a DateKey. */
export function fromKey(k: DateKey): Date {
  const [y, m, d] = parts(k);
  return new Date(y, m - 1, d);
}

function utcDay(k: DateKey): number {
  const [y, m, d] = parts(k);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

function fromUtcDay(n: number): DateKey {
  const d = new Date(n * 86_400_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function addDays(k: DateKey, n: number): DateKey {
  return fromUtcDay(utcDay(k) + n);
}

/** a − b in whole calendar days. */
export function diffDays(a: DateKey, b: DateKey): number {
  return Math.round(utcDay(a) - utcDay(b));
}

/** 0 = maandag … 6 = zondag. */
export function weekdayOf(k: DateKey): Weekday {
  // 1970-01-01 was a Thursday (weekday 3).
  return ((((Math.floor(utcDay(k)) + 3) % 7) + 7) % 7) as Weekday;
}

export function startOfWeek(k: DateKey): DateKey {
  return addDays(k, -weekdayOf(k));
}

export function addMonths(k: DateKey, n: number): DateKey {
  const [y, m, d] = parts(k);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${pad(nm)}-${pad(Math.min(d, last))}`;
}

/** Inclusive range of DateKeys. */
export function daysBetween(from: DateKey, to: DateKey): DateKey[] {
  const out: DateKey[] = [];
  const n = diffDays(to, from);
  for (let i = 0; i <= n; i++) out.push(addDays(from, i));
  return out;
}

export function toMin(t: HHMM): number {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function fromMin(min: number): HHMM {
  const norm = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(norm / 60))}:${pad(norm % 60)}`;
}

/** Epoch ms of a local wall-clock time on a date (minutes may exceed 1440). */
export function atMin(k: DateKey, minutes: number): number {
  const [y, m, d] = parts(k);
  return new Date(y, m - 1, d, 0, minutes).getTime();
}

export function at(k: DateKey, t: HHMM): number {
  return atMin(k, toMin(t));
}

export function minutesOfDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

export function hhmmOf(ms: number): HHMM {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Round epoch ms up to the next multiple of `step` minutes (local). */
export function ceilToStep(ms: number, step: number): number {
  const d = new Date(ms);
  const m = d.getHours() * 60 + d.getMinutes() + (d.getSeconds() > 0 || d.getMilliseconds() > 0 ? 1 : 0);
  const rounded = Math.ceil(m / step) * step;
  return atMin(dateKey(d), rounded);
}

// ---- Formatting (Dutch) ----------------------------------------------------

/** "donderdag 3 december" */
export function formatLong(k: DateKey): string {
  const [, m, d] = parts(k);
  return `${DAY_NAMES[weekdayOf(k)]} ${d} ${MONTH_NAMES[m - 1]}`;
}

/** "do 3 dec" */
export function formatShort(k: DateKey): string {
  const [, m, d] = parts(k);
  return `${DAY_SHORT[weekdayOf(k)]} ${d} ${MONTH_SHORT[m - 1]}`;
}

/** "3 dec" (+ year when not the current year) */
export function formatDayMonth(k: DateKey, today: DateKey): string {
  const [y, m, d] = parts(k);
  const [ty] = parts(today);
  return `${d} ${MONTH_SHORT[m - 1]}${y !== ty ? ` ${y}` : ""}`;
}

/** "vandaag", "morgen", "gisteren", "vrijdag", "do 11 dec", "3 dagen te laat" style labels. */
export function relativeDay(k: DateKey, today: DateKey): string {
  const n = diffDays(k, today);
  if (n === 0) return "vandaag";
  if (n === 1) return "morgen";
  if (n === 2) return "overmorgen";
  if (n === -1) return "gisteren";
  if (n > 2 && n < 7) return DAY_NAMES[weekdayOf(k)];
  return formatShort(k);
}

export function overdueLabel(k: DateKey, today: DateKey): string | null {
  const n = diffDays(today, k);
  if (n <= 0) return null;
  if (n === 1) return "sinds gisteren";
  return `${n} dagen te laat`;
}

/** ISO-8601 week number. */
export function isoWeek(k: DateKey): number {
  const thursday = addDays(startOfWeek(k), 3);
  const [y] = parts(thursday);
  const jan4 = `${y}-01-04`;
  return Math.floor(diffDays(startOfWeek(thursday), startOfWeek(jan4)) / 7) + 1;
}

/** ISO week key "YYYY-Www" of a date (the ISO year is the year of the week's Thursday). */
export function weekKey(k: DateKey): WeekKey {
  const [y] = parts(addDays(startOfWeek(k), 3));
  return `${y}-W${pad(isoWeek(k))}`;
}

export function isWeekKey(s: unknown): s is WeekKey {
  const m = typeof s === "string" ? /^(\d{4})-W(\d{2})$/.exec(s) : null;
  if (!m) return false;
  const w = Number(m[2]);
  return w >= 1 && w <= 53 && weekKey(addDays(startOfWeek(`${m[1]}-01-04`), (w - 1) * 7)) === s;
}

/** Monday of an ISO week. */
export function weekStart(w: WeekKey): DateKey {
  const [y, n] = w.split("-W").map(Number);
  return addDays(startOfWeek(`${y}-01-04`), (n - 1) * 7);
}

export function addWeeks(w: WeekKey, n: number): WeekKey {
  return weekKey(addDays(weekStart(w), n * 7));
}

export function durationLabel(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} u ${m} min` : `${h} uur`;
}

export function greeting(now: Date): string {
  const h = now.getHours();
  if (h < 6) return "Goedenacht";
  if (h < 12) return "Goedemorgen";
  if (h < 18) return "Goedemiddag";
  return "Goedenavond";
}
