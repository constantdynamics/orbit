import { describe, expect, it } from "vitest";
import type { FreeDayPrefs } from "../../../domain/types";
import { formatFreeRange, freeRangeDates, periodError, upcomingFreeRanges } from "../freeDaysView";

const prefs = (p: Partial<FreeDayPrefs> = {}): FreeDayPrefs => ({ holidays: true, school: null, periods: [], ...p });

describe("upcomingFreeRanges", () => {
  it("lists the next feestdagen one per line, each day its own name", () => {
    const r = upcomingFreeRanges("2026-12-05", prefs());
    expect(r.map(formatFreeRange)).toEqual([
      "vr 25 dec · Eerste kerstdag",
      "za 26 dec · Tweede kerstdag",
      "vr 1 jan · Nieuwjaarsdag",
      "vr 26 mrt · Goede Vrijdag",
      "zo 28 mrt · Eerste paasdag",
    ]);
  });

  it("collapses a school holiday into one range, feestdagen inside it included", () => {
    const r = upcomingFreeRanges("2026-12-05", prefs({ school: "noord" }), 2);
    expect(r.map(formatFreeRange)).toEqual(["za 19 dec – zo 3 jan · Kerstvakantie", "za 20 feb – zo 28 feb · Voorjaarsvakantie"]);
    expect(r[0].kind).toBe("schoolvakantie");
  });

  it("keeps the real start of a range that is already running", () => {
    const r = upcomingFreeRanges("2026-12-28", prefs({ school: "noord" }), 1);
    expect(formatFreeRange(r[0])).toBe("za 19 dec – zo 3 jan · Kerstvakantie");
  });

  it("drops ranges that ended before today", () => {
    const r = upcomingFreeRanges("2027-01-04", prefs({ school: "noord" }), 1);
    expect(r[0].name).toBe("Voorjaarsvakantie");
  });

  it("own periods: titled, untitled ('Vrij'); back-to-back periods with another name stay separate", () => {
    const r = upcomingFreeRanges(
      "2027-06-01",
      prefs({
        holidays: false,
        periods: [
          { id: "fp-a", title: "Vakantie", from: "2027-06-10", to: "2027-06-12" },
          { id: "fp-b", title: "", from: "2027-06-13", to: "2027-06-13" },
        ],
      }),
    );
    expect(r.map(formatFreeRange)).toEqual(["do 10 jun – za 12 jun · Vakantie", "zo 13 jun · Vrij"]);
  });

  it("a feestdag inside an own period belongs to that period", () => {
    const r = upcomingFreeRanges("2027-04-01", prefs({ periods: [{ id: "fp-k", title: "Weekje weg", from: "2027-04-24", to: "2027-04-30" }] }), 1);
    expect(formatFreeRange(r[0])).toBe("za 24 apr – vr 30 apr · Weekje weg");
  });

  it("is empty when nothing is free", () => {
    expect(upcomingFreeRanges("2026-12-05", prefs({ holidays: false }))).toEqual([]);
  });

  it("respects max", () => {
    expect(upcomingFreeRanges("2026-12-05", prefs(), 3)).toHaveLength(3);
  });
});

describe("freeRangeDates / periodError", () => {
  it("formats a single day and a range", () => {
    expect(freeRangeDates({ from: "2027-04-27", to: "2027-04-27" })).toBe("di 27 apr");
    expect(freeRangeDates({ from: "2027-07-10", to: "2027-08-22" })).toBe("za 10 jul – zo 22 aug");
  });

  it("validates the order of Van and Tot", () => {
    expect(periodError("2027-07-10", "2027-07-10")).toBeNull();
    expect(periodError("2027-07-10", "2027-08-22")).toBeNull();
    expect(periodError("2027-07-10", "2027-07-09")).toMatch(/voor ‘Van’/);
    expect(periodError("", "2027-07-09")).toMatch(/Kies/);
  });

  it("refuses dates that are no real calendar day (a 5-digit year typed in a date field)", () => {
    expect(periodError("2026-12-07", "20270-12-07")).toBe("Kies een geldige datum.");
    expect(periodError("2026-02-30", "2026-03-01")).toBe("Kies een geldige datum.");
    expect(periodError("2026-12-07", "2027-12-07")).toBeNull();
  });
});
