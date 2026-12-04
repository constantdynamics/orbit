import { describe, expect, it } from "vitest";
import { parseQuickAdd, splitItems } from "../parse";

// Donderdag 3 december 2026, 10:00
const ctx = {
  today: "2026-12-03",
  nowMin: 600,
  lists: [
    { id: "werk", name: "Werk" },
    { id: "prive", name: "Privé" },
    { id: "bood", name: "Boodschappen" },
  ],
};
const p = (s: string, c = ctx) => parseQuickAdd(s, c);

describe("parseQuickAdd", () => {
  it("plain title", () => {
    const r = p("e-mails beantwoorden");
    expect(r.title).toBe("E-mails beantwoorden");
    expect(r.due).toBeNull();
    expect(r.kind).toBe("task");
  });
  it("morgen + time + list + priority", () => {
    const r = p("morgen 15:00 tandarts #privé !");
    expect(r).toMatchObject({ title: "Tandarts", due: "2026-12-04", dueTime: "15:00", listId: "prive", priority: 1 });
  });
  it("weekday with op", () => {
    const r = p("bel mam op vrijdag om 10 uur");
    expect(r).toMatchObject({ title: "Bel mam", due: "2026-12-04", dueTime: "10:00" });
  });
  it("same weekday means next week", () => {
    expect(p("sporten donderdag").due).toBe("2026-12-10");
  });
  it("om 3 is afternoon", () => {
    expect(p("koffie om 3").dueTime).toBe("15:00");
  });
  it("half 4", () => {
    expect(p("ophalen om half 4").dueTime).toBe("15:30");
  });
  it("kwart voor 9 's ochtends", () => {
    expect(p("bus om kwart voor 9 's ochtends").dueTime).toBe("08:45");
  });
  it("vanavond defaults to 19:00 today", () => {
    expect(p("film kijken vanavond")).toMatchObject({ title: "Film kijken", due: "2026-12-03", dueTime: "19:00" });
  });
  it("morgenavond 8 uur = 20:00", () => {
    expect(p("feestje morgenavond 8 uur")).toMatchObject({ title: "Feestje", due: "2026-12-04", dueTime: "20:00" });
  });
  it("overmorgen + estimate", () => {
    expect(p("rapport afmaken overmorgen 2u")).toMatchObject({ title: "Rapport afmaken", due: "2026-12-05", estimateMin: 120 });
  });
  it("30 min estimate", () => {
    expect(p("opruimen 30 min").estimateMin).toBe(30);
  });
  it("anderhalf uur", () => {
    expect(p("hardlopen anderhalf uur").estimateMin).toBe(90);
  });
  it("time range → moment", () => {
    const r = p("overleg 14:00-15:30");
    expect(r).toMatchObject({ title: "Overleg", dueTime: "14:00", endTime: "15:30", kind: "moment", due: "2026-12-03" });
  });
  it("van 9 tot 17 uur", () => {
    expect(p("cursus vrijdag van 9 tot 17 uur")).toMatchObject({ title: "Cursus", due: "2026-12-04", dueTime: "09:00", endTime: "17:00" });
  });
  it("elke maandag", () => {
    const r = p("elke maandag vuilnis buiten");
    expect(r.title).toBe("Vuilnis buiten");
    expect(r.recurrence).toEqual({ freq: "weekly", interval: 1, byWeekday: [0] });
    expect(r.due).toBe("2026-12-07");
  });
  it("elke maandag en donderdag", () => {
    const r = p("gym elke maandag en donderdag");
    expect(r.recurrence?.byWeekday).toEqual([0, 3]);
    expect(r.due).toBe("2026-12-03");
  });
  it("dagelijks / elke werkdag / om de week / maandelijks", () => {
    expect(p("vitamines dagelijks").recurrence).toEqual({ freq: "daily", interval: 1 });
    expect(p("standup elke werkdag").recurrence).toEqual({ freq: "weekdays", interval: 1 });
    expect(p("planten water om de week").recurrence).toEqual({ freq: "weekly", interval: 2 });
    expect(p("huur betalen maandelijks").recurrence).toEqual({ freq: "monthly", interval: 1 });
  });
  it("ooit", () => {
    expect(p("japans leren ooit")).toMatchObject({ title: "Japans leren", someday: true, due: null });
  });
  it("explicit dates", () => {
    expect(p("verjaardag oma 12 december").due).toBe("2026-12-12");
    expect(p("belasting 1 mei").due).toBe("2027-05-01");
    expect(p("afspraak 24-12").due).toBe("2026-12-24");
    expect(p("iets op 2027-01-15").due).toBe("2027-01-15");
  });
  it("over 3 dagen / volgende week", () => {
    expect(p("terugbellen over 3 dagen").due).toBe("2026-12-06");
    expect(p("evaluatie volgende week").due).toBe("2026-12-07");
    expect(p("evaluatie volgende week woensdag").due).toBe("2026-12-09");
  });
  it("weekend", () => {
    expect(p("fietsen dit weekend").due).toBe("2026-12-05");
  });
  it("list prefix", () => {
    expect(p("Boodschappen: melk")).toMatchObject({ title: "Melk", listId: "bood" });
  });
  it("unknown list tag", () => {
    expect(p("iets #hobby")).toMatchObject({ title: "Iets", listId: null, unknownList: "hobby" });
  });
  it("bare time already passed goes to tomorrow", () => {
    expect(p("bellen 08:00").due).toBe("2026-12-04");
    expect(p("bellen 11:00").due).toBe("2026-12-03");
  });
  it("priority words", () => {
    expect(p("x !laag").priority).toBe(3);
    expect(p("x p2").priority).toBe(2);
  });
  it("afspraak keyword makes a moment when dated", () => {
    expect(p("afspraak kapper morgen 9:30").kind).toBe("moment");
  });
  it("9 uur is a time, 2 uur a duration", () => {
    expect(p("vergadering 9 uur").dueTime).toBe("09:00");
    expect(p("schilderen 2 uur").estimateMin).toBe(120);
  });
});

describe("splitItems", () => {
  it("splits shopping text", () => {
    expect(splitItems("melk, eieren en brood")).toEqual(["Melk", "Eieren", "Brood"]);
  });
});
