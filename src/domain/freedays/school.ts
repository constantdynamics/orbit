// School holidays (schoolvakanties) per region, embedded table.
//
// Source: Rijksoverheid, "Overzicht schoolvakanties per schooljaar"
// (rijksoverheid.nl/themas/onderwijs/schoolvakanties/overzicht-schoolvakanties-per-schooljaar),
// school years 2026-2027, 2027-2028 and 2028-2029. Ranges are inclusive and run
// Saturday..Sunday. Herfst- and voorjaarsvakantie are advisory dates (adviesdata):
// schools may deviate. The meivakantie is the mandatory week (schools may add one).
// Extend the table (and SCHOOL_DATA_UNTIL) when a new school year is published.
import type { DateKey, SchoolRegion } from "../types";
import { addDays, diffDays } from "../dates";

export type { SchoolRegion } from "../types";

export const SCHOOL_REGIONS: readonly SchoolRegion[] = ["noord", "midden", "zuid"];

export type SchoolHolidayName = "Herfstvakantie" | "Kerstvakantie" | "Voorjaarsvakantie" | "Meivakantie" | "Zomervakantie";
export type SchoolHoliday = { name: SchoolHolidayName; from: DateKey; to: DateKey };

const H = (name: SchoolHolidayName, from: DateKey, to: DateKey): SchoolHoliday => ({ name, from, to });

export const SCHOOL_HOLIDAYS: Readonly<Record<SchoolRegion, readonly SchoolHoliday[]>> = {
  noord: [
    // 2026-2027
    H("Herfstvakantie", "2026-10-10", "2026-10-18"),
    H("Kerstvakantie", "2026-12-19", "2027-01-03"),
    H("Voorjaarsvakantie", "2027-02-20", "2027-02-28"),
    H("Meivakantie", "2027-04-24", "2027-05-02"),
    H("Zomervakantie", "2027-07-10", "2027-08-22"),
    // 2027-2028
    H("Herfstvakantie", "2027-10-16", "2027-10-24"),
    H("Kerstvakantie", "2027-12-25", "2028-01-09"),
    H("Voorjaarsvakantie", "2028-02-19", "2028-02-27"),
    H("Meivakantie", "2028-04-29", "2028-05-07"),
    H("Zomervakantie", "2028-07-15", "2028-08-27"),
    // 2028-2029
    H("Herfstvakantie", "2028-10-14", "2028-10-22"),
    H("Kerstvakantie", "2028-12-23", "2029-01-07"),
    H("Voorjaarsvakantie", "2029-02-17", "2029-02-25"),
    H("Meivakantie", "2029-04-28", "2029-05-06"),
    H("Zomervakantie", "2029-07-21", "2029-09-02"),
  ],
  midden: [
    // 2026-2027
    H("Herfstvakantie", "2026-10-17", "2026-10-25"),
    H("Kerstvakantie", "2026-12-19", "2027-01-03"),
    H("Voorjaarsvakantie", "2027-02-20", "2027-02-28"),
    H("Meivakantie", "2027-04-24", "2027-05-02"),
    H("Zomervakantie", "2027-07-17", "2027-08-29"),
    // 2027-2028
    H("Herfstvakantie", "2027-10-16", "2027-10-24"),
    H("Kerstvakantie", "2027-12-25", "2028-01-09"),
    H("Voorjaarsvakantie", "2028-02-26", "2028-03-05"),
    H("Meivakantie", "2028-04-29", "2028-05-07"),
    H("Zomervakantie", "2028-07-08", "2028-08-20"),
    // 2028-2029
    H("Herfstvakantie", "2028-10-21", "2028-10-29"),
    H("Kerstvakantie", "2028-12-23", "2029-01-07"),
    H("Voorjaarsvakantie", "2029-02-17", "2029-02-25"),
    H("Meivakantie", "2029-04-28", "2029-05-06"),
    H("Zomervakantie", "2029-07-07", "2029-08-19"),
  ],
  zuid: [
    // 2026-2027
    H("Herfstvakantie", "2026-10-17", "2026-10-25"),
    H("Kerstvakantie", "2026-12-19", "2027-01-03"),
    H("Voorjaarsvakantie", "2027-02-13", "2027-02-21"),
    H("Meivakantie", "2027-04-24", "2027-05-02"),
    H("Zomervakantie", "2027-07-24", "2027-09-05"),
    // 2027-2028
    H("Herfstvakantie", "2027-10-23", "2027-10-31"),
    H("Kerstvakantie", "2027-12-25", "2028-01-09"),
    H("Voorjaarsvakantie", "2028-02-26", "2028-03-05"),
    H("Meivakantie", "2028-04-29", "2028-05-07"),
    H("Zomervakantie", "2028-07-22", "2028-09-03"),
    // 2028-2029
    H("Herfstvakantie", "2028-10-21", "2028-10-29"),
    H("Kerstvakantie", "2028-12-23", "2029-01-07"),
    H("Voorjaarsvakantie", "2029-02-10", "2029-02-18"),
    H("Meivakantie", "2029-04-28", "2029-05-06"),
    H("Zomervakantie", "2029-07-14", "2029-08-26"),
  ],
};

/** First date the table covers (after every region's zomervakantie 2026). */
export const SCHOOL_DATA_FROM: DateKey = "2026-09-01";
/** Last date the table covers (end of the last zomervakantie in it). After this: "nog niet bekend". */
export const SCHOOL_DATA_UNTIL: DateKey = "2029-09-02";

/** True when the table knows whether `date` is a school holiday. */
export function schoolDataCovers(date: DateKey): boolean {
  return date >= SCHOOL_DATA_FROM && date <= SCHOOL_DATA_UNTIL;
}

const regionIndex = new Map<SchoolRegion, Map<DateKey, SchoolHolidayName>>();

function indexFor(region: SchoolRegion): Map<DateKey, SchoolHolidayName> {
  let m = regionIndex.get(region);
  if (!m) {
    m = new Map();
    for (const h of SCHOOL_HOLIDAYS[region]) {
      const n = diffDays(h.to, h.from);
      for (let i = 0; i <= n; i++) {
        const d = addDays(h.from, i);
        if (!m.has(d)) m.set(d, h.name);
      }
    }
    regionIndex.set(region, m);
  }
  return m;
}

/** The school holiday of `region` on `date`, or null (also outside the table). */
export function schoolHolidayOn(date: DateKey, region: SchoolRegion): { name: SchoolHolidayName } | null {
  if (!SCHOOL_REGIONS.includes(region)) return null;
  const name = indexFor(region).get(date);
  return name ? { name } : null;
}
