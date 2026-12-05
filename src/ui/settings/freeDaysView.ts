// View helpers for the "Vrije dagen" card (Meer) and the free-day labels.
// Pure; relative imports only (vitest has no "@/" alias).
import { addDays, diffDays, formatShort } from "../../domain/dates";
import { freeDaysBetween, type FreeDayKind, isValidDateKey } from "../../domain/freedays";
import type { DateKey, FreeDayPrefs } from "../../domain/types";

export type FreeRange = { from: DateKey; to: DateKey; name: string; kind: FreeDayKind };

/** How far "Komende vrije dagen" looks ahead (and back, for a holiday that already started). */
const AHEAD_DAYS = 400;
const BACK_DAYS = 62;

/**
 * The next `max` free stretches that end today or later. Consecutive free days with the
 * same name are one range; a feestdag inside a vacation (Eerste kerstdag in the
 * Kerstvakantie) belongs to that vacation, so "za 19 dec – zo 3 jan · Kerstvakantie" stays
 * one line. A vacation that already started keeps its real start date.
 */
export function upcomingFreeRanges(today: DateKey, prefs: FreeDayPrefs, max = 5): FreeRange[] {
  const from = addDays(today, -BACK_DAYS);
  const to = addDays(today, AHEAD_DAYS);
  const all = freeDaysBetween(from, to, prefs);
  // The same range without feestdagen: the vacation (if any) a feestdag falls in.
  const vacations = prefs.holidays ? freeDaysBetween(from, to, { ...prefs, holidays: false }) : all;
  const out: FreeRange[] = [];
  let cur: FreeRange | null = null;
  for (const d of Object.keys(all).sort()) {
    const fd = vacations[d] ?? all[d];
    if (cur && cur.name === fd.name && cur.kind === fd.kind && diffDays(d, cur.to) === 1) {
      cur.to = d;
      continue;
    }
    if (cur && cur.to >= today) {
      out.push(cur);
      if (out.length >= max) return out;
    }
    cur = { from: d, to: d, name: fd.name, kind: fd.kind };
  }
  if (cur && cur.to >= today && out.length < max) out.push(cur);
  return out;
}

/** "vr 25 dec" or "za 19 dec – zo 3 jan". */
export function freeRangeDates(r: Pick<FreeRange, "from" | "to">): string {
  return r.from === r.to ? formatShort(r.from) : `${formatShort(r.from)} – ${formatShort(r.to)}`;
}

/** "vr 25 dec · Eerste kerstdag", "za 19 dec – zo 3 jan · Kerstvakantie". */
export function formatFreeRange(r: FreeRange): string {
  return `${freeRangeDates(r)} · ${r.name}`;
}

/** Inline validation of an own free period (Dutch); null = valid. */
export function periodError(from: string, to: string): string | null {
  if (!from || !to) return "Kies een begin- en einddatum.";
  // A typed year with 5 digits ("20270-12-07") would compare as a later date and hide every day.
  if (!isValidDateKey(from) || !isValidDateKey(to)) return "Kies een geldige datum.";
  if (to < from) return "‘Tot’ ligt voor ‘Van’. Kies een latere einddatum.";
  return null;
}
