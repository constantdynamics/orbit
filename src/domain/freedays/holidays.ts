// Dutch public holidays (feestdagen), computed. Pure and deterministic.
import { addDays, weekdayOf } from "../dates";
import type { DateKey } from "../types";

export type PublicHoliday = { date: DateKey; name: string };

const pad = (n: number) => String(n).padStart(2, "0");
const key = (y: number, m: number, d: number): DateKey => `${y}-${pad(m)}-${pad(d)}`;

/** Easter Sunday (Gregorian calendar), anonymous Gregorian computus (Meeus/Jones/Butcher). */
export function easterSunday(year: number): DateKey {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return key(year, month, day);
}

/** Koningsdag: 27 april, or 26 april when the 27th is a Sunday. */
export function koningsdag(year: number): DateKey {
  const d = key(year, 4, 27);
  return weekdayOf(d) === 6 ? key(year, 4, 26) : d;
}

/** All Dutch public holidays of a year, sorted by date. Bevrijdingsdag counts every year. */
export function dutchPublicHolidays(year: number): PublicHoliday[] {
  const easter = easterSunday(year);
  const list: PublicHoliday[] = [
    { date: key(year, 1, 1), name: "Nieuwjaarsdag" },
    { date: addDays(easter, -2), name: "Goede Vrijdag" },
    { date: easter, name: "Eerste paasdag" },
    { date: addDays(easter, 1), name: "Tweede paasdag" },
    { date: koningsdag(year), name: "Koningsdag" },
    { date: key(year, 5, 5), name: "Bevrijdingsdag" },
    { date: addDays(easter, 39), name: "Hemelvaartsdag" },
    { date: addDays(easter, 49), name: "Eerste pinksterdag" },
    { date: addDays(easter, 50), name: "Tweede pinksterdag" },
    { date: key(year, 12, 25), name: "Eerste kerstdag" },
    { date: key(year, 12, 26), name: "Tweede kerstdag" },
  ];
  // Stable sort: on a collision (Koningsdag can never hit Easter, but keep it safe) the first stays first.
  return list.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
}

const yearCache = new Map<number, Map<DateKey, string>>();

/** Holiday name on a date, or null. Cached per year. */
export function publicHolidayOn(date: DateKey): string | null {
  const year = Number(date.slice(0, 4));
  let m = yearCache.get(year);
  if (!m) {
    m = new Map();
    for (const h of dutchPublicHolidays(year)) if (!m.has(h.date)) m.set(h.date, h.name);
    yearCache.set(year, m);
  }
  return m.get(date) ?? null;
}
