// Vrije dagen: which days skip the fixed week. A day is free when it is a Dutch
// public holiday (if enabled), inside one of the user's own free periods, or a
// school holiday of the chosen region. Pure and deterministic.
import { addDays, diffDays } from "../dates";
import type { DateKey, FreeDayPrefs, FreePeriod, SchoolRegion } from "../types";
import { publicHolidayOn } from "./holidays";
import { SCHOOL_REGIONS, schoolHolidayOn } from "./school";

export type { FreeDayPrefs, FreePeriod, SchoolRegion } from "../types";
export { dutchPublicHolidays, easterSunday, koningsdag, publicHolidayOn, type PublicHoliday } from "./holidays";
export {
  SCHOOL_DATA_FROM, SCHOOL_DATA_UNTIL, SCHOOL_HOLIDAYS, SCHOOL_REGIONS, schoolDataCovers, schoolHolidayOn,
  type SchoolHoliday, type SchoolHolidayName,
} from "./school";

export type FreeDayKind = "feestdag" | "vakantie" | "schoolvakantie";
export type FreeDay = { name: string; kind: FreeDayKind };

export const DEFAULT_FREE_DAYS: FreeDayPrefs = { holidays: true, school: null, periods: [] };

/** Label for an own period without a title. */
export const FREE_PERIOD_FALLBACK = "Vrij";

export const MAX_FREE_PERIODS = 200;
export const MAX_FREE_PERIOD_TITLE = 60;
const PERIOD_ID = /^[A-Za-z0-9_-]{1,40}$/;

/** A real calendar date in "YYYY-MM-DD" form (rejects 2026-02-30, 2026-13-01). */
export function isValidDateKey(s: unknown): s is DateKey {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const m = Number(s.slice(5, 7));
  const d = Number(s.slice(8, 10));
  if (m < 1 || m > 12 || d < 1) return false;
  return addDays(s, 0) === s;
}

/** The free day on `date`, or null. Priority: feestdag > own period > schoolvakantie. */
export function freeDayOn(date: DateKey, prefs: FreeDayPrefs): FreeDay | null {
  if (prefs.holidays) {
    const name = publicHolidayOn(date);
    if (name) return { name, kind: "feestdag" };
  }
  for (const p of prefs.periods) {
    if (date >= p.from && date <= p.to) return { name: p.title.trim() || FREE_PERIOD_FALLBACK, kind: "vakantie" };
  }
  if (prefs.school) {
    const s = schoolHolidayOn(date, prefs.school);
    if (s) return { name: s.name, kind: "schoolvakantie" };
  }
  return null;
}

/** "Koningsdag · vrij"; an untitled own period reads just "Vrij". */
export function freeDayLabel(fd: FreeDay): string {
  return fd.name === FREE_PERIOD_FALLBACK ? FREE_PERIOD_FALLBACK : `${fd.name} · vrij`;
}

/**
 * Free days in [from, to] inclusive, keyed by date (dates that are not free are
 * absent). Holiday and school lookups are cached per year/region, so a week or
 * month view is cheap.
 */
export function freeDaysBetween(from: DateKey, to: DateKey, prefs: FreeDayPrefs): Record<DateKey, FreeDay> {
  const out: Record<DateKey, FreeDay> = {};
  const n = diffDays(to, from);
  if (!(n >= 0)) return out;
  // Only own periods that overlap the range need checking per day.
  const periods = prefs.periods.filter((p) => p.from <= to && p.to >= from);
  const narrowed: FreeDayPrefs = { ...prefs, periods };
  for (let i = 0; i <= n; i++) {
    const d = addDays(from, i);
    const fd = freeDayOn(d, narrowed);
    if (fd) out[d] = fd;
  }
  return out;
}

/** Strict, never-throwing validation of synced/imported prefs; invalid parts fall back or are dropped. */
export function normalizeFreeDayPrefs(raw: unknown): FreeDayPrefs {
  const d = DEFAULT_FREE_DAYS;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...d, periods: [] };
  const v = raw as Record<string, unknown>;
  const holidays = typeof v.holidays === "boolean" ? v.holidays : d.holidays;
  const school =
    v.school === null ? null
    : typeof v.school === "string" && (SCHOOL_REGIONS as readonly string[]).includes(v.school) ? (v.school as SchoolRegion)
    : d.school;
  const periods: FreePeriod[] = [];
  const seen = new Set<string>();
  if (Array.isArray(v.periods)) {
    for (const p of v.periods) {
      if (periods.length >= MAX_FREE_PERIODS) break;
      const fp = normalizePeriod(p);
      if (!fp || seen.has(fp.id)) continue;
      seen.add(fp.id);
      periods.push(fp);
    }
  }
  return { holidays, school, periods };
}

function normalizePeriod(raw: unknown): FreePeriod | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== "string" || !PERIOD_ID.test(p.id)) return null;
  if (typeof p.title !== "string") return null;
  if (!isValidDateKey(p.from) || !isValidDateKey(p.to) || p.from > p.to) return null;
  const title = Array.from(p.title.trim()).slice(0, MAX_FREE_PERIOD_TITLE).join("").trim();
  return { id: p.id, title, from: p.from, to: p.to };
}
