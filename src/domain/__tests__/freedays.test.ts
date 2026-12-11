import { describe, expect, it } from "vitest";
import { NO_ICON, occurrencesBetween, occurrencesOn, type AgendaSource } from "../agenda";
import { weekdayOf } from "../dates";
import {
  DEFAULT_FREE_DAYS, dutchPublicHolidays, easterSunday, freeDayLabel, freeDayOn, freeDaysBetween, isValidDateKey,
  normalizeFreeDayPrefs, SCHOOL_DATA_UNTIL, SCHOOL_HOLIDAYS, SCHOOL_REGIONS, schoolDataCovers, schoolHolidayOn,
} from "../freedays";
import { defaultCategories, defaultSettings, emptyCollections, normalizeSettings, SEED_TIME } from "../seed";
import type { FreeDayPrefs, Moment, MomentException, Settings } from "../types";

const meta = (id: string) => ({ id, createdAt: SEED_TIME, updatedAt: SEED_TIME, deletedAt: null });
const routine = (id: string, p: Partial<Extract<Moment, { kind: "routine" }>> = {}): Moment => ({
  ...meta(id), kind: "routine", title: id, categoryId: "cat-werk", icon: null, color: null, start: "09:00", end: "17:00",
  allDay: false, notes: "", prep: [], remindAtStart: false, weekdays: [0, 1, 2, 3, 4], from: null, until: null, ...p,
});
const once = (id: string, p: Partial<Extract<Moment, { kind: "once" }>> = {}): Moment => ({
  ...meta(id), kind: "once", title: id, categoryId: null, icon: null, color: null, start: "15:00", end: "16:00",
  allDay: false, notes: "", prep: [], remindAtStart: false, date: "2026-04-27", ...p,
});
const prefs = (p: Partial<FreeDayPrefs> = {}): FreeDayPrefs => ({ holidays: true, school: null, periods: [], ...p });
const src = (moments: Moment[], freeDays?: FreeDayPrefs, exceptions: MomentException[] = []): AgendaSource => ({
  moments: Object.fromEntries(moments.map((m) => [m.id, m])),
  exceptions: Object.fromEntries(exceptions.map((e) => [e.id, e])),
  categories: defaultCategories(),
  prepChecks: {},
  ...(freeDays ? { meta: { settings: { freeDays } } } : {}),
});
const dates = (s: AgendaSource, from: string, to: string) => occurrencesBetween(s, from, to).map((o) => o.date);

describe("feestdagen", () => {
  it("easter (anonymous Gregorian computus)", () => {
    expect(easterSunday(2024)).toBe("2024-03-31");
    expect(easterSunday(2025)).toBe("2025-04-20");
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(easterSunday(2027)).toBe("2027-03-28");
    expect(easterSunday(2028)).toBe("2028-04-16");
    expect(easterSunday(2029)).toBe("2029-04-01");
    expect(easterSunday(2030)).toBe("2030-04-21");
  });
  it("all holidays of 2026 with Dutch names, sorted", () => {
    expect(dutchPublicHolidays(2026)).toEqual([
      { date: "2026-01-01", name: "Nieuwjaarsdag" },
      { date: "2026-04-03", name: "Goede Vrijdag" },
      { date: "2026-04-05", name: "Eerste paasdag" },
      { date: "2026-04-06", name: "Tweede paasdag" },
      { date: "2026-04-27", name: "Koningsdag" },
      { date: "2026-05-05", name: "Bevrijdingsdag" },
      { date: "2026-05-14", name: "Hemelvaartsdag" },
      { date: "2026-05-24", name: "Eerste pinksterdag" },
      { date: "2026-05-25", name: "Tweede pinksterdag" },
      { date: "2026-12-25", name: "Eerste kerstdag" },
      { date: "2026-12-26", name: "Tweede kerstdag" },
    ]);
  });
  it("Koningsdag moves to 26 april when the 27th is a Sunday", () => {
    const kd = (y: number) => dutchPublicHolidays(y).find((h) => h.name === "Koningsdag")!.date;
    expect(kd(2025)).toBe("2025-04-26");
    expect(kd(2026)).toBe("2026-04-27");
    expect(kd(2031)).toBe("2031-04-26");
  });
  it("Hemelvaart, Pinksteren, Bevrijdingsdag every year", () => {
    const find = (y: number, n: string) => dutchPublicHolidays(y).find((h) => h.name === n)!.date;
    expect(find(2027, "Hemelvaartsdag")).toBe("2027-05-06");
    expect(find(2027, "Eerste pinksterdag")).toBe("2027-05-16");
    expect(find(2027, "Tweede pinksterdag")).toBe("2027-05-17");
    expect(find(2027, "Bevrijdingsdag")).toBe("2027-05-05");
    expect(find(2028, "Bevrijdingsdag")).toBe("2028-05-05");
  });
});

describe("schoolvakanties", () => {
  it("table is sane: 15 ranges per region, Saturday..Sunday, sorted, no overlap", () => {
    for (const r of SCHOOL_REGIONS) {
      const list = SCHOOL_HOLIDAYS[r];
      expect(list.length).toBe(15);
      list.forEach((h, i) => {
        expect(isValidDateKey(h.from) && isValidDateKey(h.to)).toBe(true);
        expect(h.from <= h.to).toBe(true);
        expect(weekdayOf(h.from)).toBe(5);
        expect(weekdayOf(h.to)).toBe(6);
        if (i > 0) expect(list[i - 1].to < h.from).toBe(true);
        expect(h.to <= SCHOOL_DATA_UNTIL).toBe(true);
      });
    }
    expect(SCHOOL_DATA_UNTIL).toBe("2029-09-02");
  });
  it("lookup per region, inclusive bounds", () => {
    expect(schoolHolidayOn("2026-10-10", "noord")).toEqual({ name: "Herfstvakantie" });
    expect(schoolHolidayOn("2026-10-18", "noord")).toEqual({ name: "Herfstvakantie" });
    expect(schoolHolidayOn("2026-10-19", "noord")).toBeNull();
    expect(schoolHolidayOn("2026-10-12", "midden")).toBeNull();
    expect(schoolHolidayOn("2026-10-19", "midden")).toEqual({ name: "Herfstvakantie" });
    expect(schoolHolidayOn("2027-02-15", "zuid")).toEqual({ name: "Voorjaarsvakantie" });
    expect(schoolHolidayOn("2027-02-15", "noord")).toBeNull();
    expect(schoolHolidayOn("2027-01-01", "zuid")).toEqual({ name: "Kerstvakantie" });
    expect(schoolHolidayOn("2029-09-02", "noord")).toEqual({ name: "Zomervakantie" });
    expect(schoolHolidayOn("2030-07-30", "noord")).toBeNull();
    expect(schoolDataCovers("2029-09-03")).toBe(false);
    expect(schoolDataCovers("2027-03-01")).toBe(true);
  });
});

describe("vrije dagen", () => {
  it("priority feestdag > own period > schoolvakantie", () => {
    const p = prefs({ school: "noord", periods: [{ id: "p1", title: "Skiën", from: "2026-12-21", to: "2026-12-27" }] });
    expect(freeDayOn("2026-12-25", p)).toEqual({ name: "Eerste kerstdag", kind: "feestdag" });
    expect(freeDayOn("2026-12-22", p)).toEqual({ name: "Skiën", kind: "vakantie" });
    expect(freeDayOn("2026-12-30", p)).toEqual({ name: "Kerstvakantie", kind: "schoolvakantie" });
    expect(freeDayOn("2026-12-25", { ...p, holidays: false })).toEqual({ name: "Skiën", kind: "vakantie" });
    expect(freeDayOn("2027-03-10", p)).toBeNull();
  });
  it("untitled period is 'Vrij'; labels", () => {
    const p = prefs({ holidays: false, periods: [{ id: "x", title: "  ", from: "2027-03-01", to: "2027-03-01" }] });
    const fd = freeDayOn("2027-03-01", p)!;
    expect(fd).toEqual({ name: "Vrij", kind: "vakantie" });
    expect(freeDayLabel(fd)).toBe("Vrij");
    expect(freeDayLabel({ name: "Koningsdag", kind: "feestdag" })).toBe("Koningsdag · vrij");
  });
  it("freeDaysBetween over a week and an empty range", () => {
    expect(freeDaysBetween("2026-04-27", "2026-05-05", prefs())).toEqual({
      "2026-04-27": { name: "Koningsdag", kind: "feestdag" },
      "2026-05-05": { name: "Bevrijdingsdag", kind: "feestdag" },
    });
    expect(freeDaysBetween("2026-04-27", "2026-05-05", prefs({ holidays: false }))).toEqual({});
    expect(freeDaysBetween("2026-05-05", "2026-04-27", prefs())).toEqual({});
    const yearEnd = freeDaysBetween("2026-12-28", "2027-01-02", prefs({ school: "zuid" }));
    expect(Object.keys(yearEnd)).toHaveLength(6);
    expect(yearEnd["2027-01-01"]).toEqual({ name: "Nieuwjaarsdag", kind: "feestdag" });
  });
});

describe("settings.freeDays", () => {
  it("default: feestdagen on, school off, no periods", () => {
    expect(defaultSettings.freeDays).toEqual({ holidays: true, school: null, periods: [] });
    expect(DEFAULT_FREE_DAYS).toEqual(defaultSettings.freeDays);
    expect(emptyCollections().meta.settings.freeDays).toEqual(defaultSettings.freeDays);
    expect(normalizeSettings(undefined).freeDays).toEqual(defaultSettings.freeDays);
    expect(normalizeSettings({ energy: "low" }).freeDays).toEqual(defaultSettings.freeDays);
  });
  it("keeps valid prefs", () => {
    const fd: FreeDayPrefs = {
      holidays: false,
      school: "midden",
      periods: [{ id: "Zomer_1-a", title: "Zomer 🌞", from: "2027-07-01", to: "2027-07-14" }],
    };
    expect(normalizeSettings({ freeDays: fd }).freeDays).toEqual(fd);
    expect(normalizeFreeDayPrefs({ holidays: true, school: null, periods: [] })).toEqual(DEFAULT_FREE_DAYS);
  });
  it("drops or repairs invalid parts, never throws", () => {
    const n = (v: unknown) => normalizeSettings({ freeDays: v } as unknown as Partial<Settings>).freeDays;
    for (const bad of [null, 1, "x", [], true]) expect(n(bad)).toEqual(DEFAULT_FREE_DAYS);
    expect(n({ holidays: "yes", school: "oost", periods: "no" })).toEqual(DEFAULT_FREE_DAYS);
    expect(n({ holidays: false, school: null })).toEqual({ holidays: false, school: null, periods: [] });
    const ok = { id: "ok", title: "Ok", from: "2027-01-01", to: "2027-01-02" };
    const res = n({
      holidays: true,
      school: "zuid",
      periods: [
        ok,
        { ...ok }, // duplicate id
        { ...ok, id: "bad id" },
        { ...ok, id: "x".repeat(41) },
        { ...ok, id: "t1", title: 5 },
        { ...ok, id: "d1", from: "2027-02-30" },
        { ...ok, id: "d2", from: "2027-1-01" },
        { ...ok, id: "d3", from: "2027-01-03" }, // from > to
        { ...ok, id: "long", title: `  ${"é".repeat(70)}  ` },
        null,
        "x",
      ],
    });
    expect(res.school).toBe("zuid");
    expect(res.periods.map((p) => p.id)).toEqual(["ok", "long"]);
    expect(res.periods[1].title).toBe("é".repeat(60));
  });
  it("caps periods at 200", () => {
    const many = Array.from({ length: 250 }, (_, i) => ({ id: `p${i}`, title: "", from: "2027-01-01", to: "2027-01-01" }));
    expect(normalizeFreeDayPrefs({ holidays: true, school: null, periods: many }).periods).toHaveLength(200);
  });
});

describe("agenda on free days", () => {
  const week = ["2026-04-27", "2026-04-28", "2026-04-29", "2026-04-30", "2026-05-01"];

  it("without freeDays prefs nothing changes", () => {
    expect(dates(src([routine("werk")]), "2026-04-27", "2026-05-03")).toEqual(week);
  });
  it("routine skipped on Koningsdag; once moments stay", () => {
    const s = src([routine("werk"), once("tandarts")], prefs());
    expect(occurrencesBetween(s, "2026-04-27", "2026-05-03").map((o) => `${o.momentId} ${o.date}`)).toEqual([
      "tandarts 2026-04-27", "werk 2026-04-28", "werk 2026-04-29", "werk 2026-04-30", "werk 2026-05-01",
    ]);
    expect(dates(src([routine("werk")], prefs({ holidays: false })), "2026-04-27", "2026-05-03")).toEqual(week);
  });
  it("school-holiday weekday: noord skips, null and midden keep", () => {
    const day = "2026-10-12"; // maandag in herfstvakantie noord
    expect(occurrencesOn(src([routine("werk")], prefs({ school: "noord" })), day)).toEqual([]);
    expect(occurrencesOn(src([routine("werk")], prefs({ school: null })), day)).toHaveLength(1);
    expect(occurrencesOn(src([routine("werk")], prefs({ school: "midden" })), day)).toHaveLength(1);
  });
  it("own period skips the whole fixed week inside it", () => {
    const p = prefs({ periods: [{ id: "v", title: "Vakantie", from: "2026-12-08", to: "2026-12-10" }] });
    expect(dates(src([routine("werk"), routine("sport", { start: "19:00", end: "20:00", weekdays: [1, 3] })], p), "2026-12-07", "2026-12-13"))
      .toEqual(["2026-12-07", "2026-12-11"]);
  });
  it("an exception with a change keeps the occurrence; skip/no-change exceptions do not", () => {
    const ex: MomentException[] = [
      { ...meta("e1"), momentId: "werk", date: "2026-04-27", skip: false, change: { start: "10:00" } },
      { ...meta("e2"), momentId: "sport", date: "2026-04-27", skip: false, change: null },
    ];
    const s = src([routine("werk"), routine("sport", { start: "19:00", end: "20:00", weekdays: [0] })], prefs(), ex);
    const occ = occurrencesOn(s, "2026-04-27");
    expect(occ.map((o) => `${o.momentId} ${o.start}`)).toEqual(["werk 10:00"]);
    expect(occ[0].changed).toBe(true);
    // Moved from a free day to a normal day: kept on the new date.
    const moved: MomentException[] = [
      { ...meta("e3"), momentId: "werk", date: "2026-04-27", skip: false, change: { date: "2026-05-02" } },
    ];
    expect(dates(src([routine("werk")], prefs(), moved), "2026-04-27", "2026-05-03")).toEqual([...week.slice(1), "2026-05-02"]);
    // A skip exception still wins.
    const skip: MomentException[] = [
      { ...meta("e4"), momentId: "werk", date: "2026-04-27", skip: true, change: { start: "10:00" } },
    ];
    expect(occurrencesOn(src([routine("werk")], prefs(), skip), "2026-04-27")).toEqual([]);
  });
  it("works when passing the whole Collections object (defaults: feestdagen vrij)", () => {
    const db = emptyCollections();
    db.moments = { werk: routine("werk") };
    expect(occurrencesBetween(db, "2026-04-27", "2026-05-03").map((o) => o.date)).toEqual(week.slice(1));
  });
});

describe("Geen icoon", () => {
  it("NO_ICON yields null, null falls back to the category icon", () => {
    const s = src([
      once("a", { categoryId: "cat-werk", icon: NO_ICON }),
      once("b", { categoryId: "cat-werk", icon: null, start: "16:00", end: "17:00" }),
      once("c", { categoryId: "cat-werk", icon: "coffee", start: "17:00", end: "18:00" }),
    ]);
    expect(occurrencesOn(s, "2026-04-27").map((o) => o.icon)).toEqual([null, "briefcase", "coffee"]);
    expect(NO_ICON).toBe("none");
  });
});
