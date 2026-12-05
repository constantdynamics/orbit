import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { atMin, toMin } from "../../../domain/dates";
import type { DayPlan, Occurrence, Task, TaskList } from "../../../domain/types";
import { buildDayItems, dialGeometry, dialLabel, dialModel, freeLabel, minOfDay, nextItemKey, type DayInput } from "../dayItems";

// Demo day from SPEC-PLANETARIUM §6a: Thursday 3 Dec 2026, now 08:12. Werk 09:00–17:00 (routine)
// with a one-off lunch 12:30–13:15 on top, Hardlopen 18:30–19:30 (one-off, prep 17:30), bed 22:45.
const TODAY = "2026-12-03";
const TOMORROW = "2026-12-04";
const NOW = atMin(TODAY, 8 * 60 + 12);
const meta = { createdAt: "2026-12-01T08:00:00.000Z", updatedAt: "2026-12-01T08:00:00.000Z", deletedAt: null };

function occ(id: string, kind: "routine" | "once", title: string, start: string, end: string, color: string, extra: Partial<Occurrence> = {}, date = TODAY): Occurrence {
  const s = toMin(start);
  let e = toMin(end);
  if (e <= s) e += 1440;
  return {
    key: `${id}@${date}`,
    momentId: id,
    kind,
    date,
    originalDate: date,
    title,
    icon: null,
    color,
    categoryId: null,
    allDay: false,
    start,
    end,
    startMs: atMin(date, s),
    endMs: atMin(date, e),
    notes: "",
    prep: [],
    prepDone: [],
    remindAtStart: false,
    changed: false,
    ...extra,
  };
}

function task(id: string, title: string, extra: Partial<Task> = {}): Task {
  return { id, ...meta, title, notes: "", listId: null, priority: null, due: TODAY, dueTime: null, estimateMin: null, energy: null, recurrence: null, checklist: [], doneAt: null, order: 1, ...extra };
}

const werk = occ("werk", "routine", "Werk", "09:00", "17:00", "#7AA2FF");
const lunch = occ("lunch", "once", "Lunch met Sanne", "12:30", "13:15", "#FFB648");
const run = occ("run", "once", "Hardlopen", "18:30", "19:30", "#4BE3B0", {
  prep: [{ id: "kleding", title: "Sportkleding klaarleggen", offsetMin: 60, remind: true }],
});
const allDay = occ("pakjes", "once", "Pakjesavond", "00:00", "00:00", "#FF8FB8", { allDay: true });
const tomorrowRun = occ("run2", "once", "Vroeg zwemmen", "06:30", "07:30", "#4BE3B0", {
  prep: [{ id: "tas", title: "Tas inpakken", offsetMin: 600, remind: false }],
}, TOMORROW);

const lists: Record<string, TaskList> = {
  prive: { id: "prive", ...meta, name: "Privé", icon: "house", color: "#FF8FB8", kind: "tasks", order: 1 },
};
const tasks: Record<string, Task> = {
  offerte: task("offerte", "Offerte afronden", { estimateMin: 30 }),
  mail: task("mail", "Mail aan team", { dueTime: "17:15", listId: "prive" }),
  morgen: task("morgen", "Morgen bellen", { due: TOMORROW, dueTime: "10:00" }),
  weg: task("weg", "Verwijderd", { dueTime: "11:00", deletedAt: "2026-12-02T08:00:00.000Z" }),
};
const plan: DayPlan = {
  id: TODAY,
  ...meta,
  date: TODAY,
  status: "draft",
  items: [
    { id: "p1", kind: "task", taskId: "offerte", title: "Offerte afronden", start: "08:15", durationMin: 30 },
    { id: "p2", kind: "break", taskId: null, title: "Pauze", start: "10:30", durationMin: 15 },
  ],
};

const input = (over: Partial<DayInput> = {}): DayInput => ({
  nowMs: NOW,
  today: TODAY,
  occ2: [werk, lunch, run, allDay, tomorrowRun],
  occToday: [werk, lunch, run, allDay],
  plan,
  tasks,
  lists,
  settings: { wake: "07:00", sleep: "22:45", winddown: { enabled: true, remind: false } },
  ...over,
});

describe("buildDayItems", () => {
  const items = buildDayItems(input());

  it("lists today's blocks, prep steps, plan items, timed tasks and bedtime in time order", () => {
    expect(items.map((x) => `${x.time} ${x.title}`)).toEqual([
      "08:15–08:45 Offerte afronden",
      "09:00–17:00 Werk",
      "10:30–10:45 Pauze",
      "12:30–13:15 Lunch met Sanne",
      "17:15 Mail aan team",
      "17:30 Sportkleding klaarleggen",
      "18:30–19:30 Hardlopen",
      "20:30 Tas inpakken",
      "22:45 Naar bed",
    ]);
  });

  it("keeps the stable keys and pure refs (no closures)", () => {
    const keys = items.map((x) => x.key);
    expect(keys).toContain("occ:werk@2026-12-03");
    expect(keys).toContain("prep:run@2026-12-03:kleding");
    expect(keys).toContain("plan:p1");
    expect(keys).toContain("task:mail");
    expect(keys).toContain("sleep");
    expect(items.find((x) => x.key === "plan:p1")!.ref).toEqual({ planItemId: "p1", taskId: "offerte" });
    expect(items.find((x) => x.key === "prep:run@2026-12-03:kleding")!.ref).toEqual({ occKey: "run@2026-12-03", stepId: "kleding" });
    expect(items.every((x) => Object.values(x).every((v) => typeof v !== "function"))).toBe(true);
  });

  it("computes end minutes, meta, colours, nesting and checkbox labels", () => {
    const by = (k: string) => items.find((x) => x.key === k)!;
    expect(by("occ:werk@2026-12-03")).toMatchObject({ startMin: 540, endMin: 1020, routine: true, meta: "Vast", color: "#7AA2FF" });
    expect(by("occ:run@2026-12-03")).toMatchObject({ endMin: 1170, routine: false, meta: "Afspraak · voorbereiding 0/1" });
    expect(by("plan:p1")).toMatchObject({ kind: "plan", endMin: 525, current: false, checkLabel: "Offerte afronden: afvinken" });
    expect(by("plan:p2")).toMatchObject({ kind: "break", icon: "coffee", checkLabel: null });
    expect(by("task:mail")).toMatchObject({ endMin: null, meta: "Taak · Privé", color: "#FF8FB8", icon: "house" });
    expect(by("sleep")).toMatchObject({ startMin: 1365, meta: "Slaapplanner · wekker 07:00", checkLabel: null });
    // An agenda block without icon (Geen icoon, or no category) keeps icon null: no fallback icon.
    expect(by("occ:werk@2026-12-03").icon).toBeNull();
    expect(buildDayItems(input({ occToday: [{ ...werk, icon: "briefcase" }] })).find((x) => x.kind === "moment")!.icon).toBe("briefcase");
    // Pauze 10:30 lies inside Werk; Mail 17:15 starts after Werk ends (17:00).
    expect(by("plan:p2").nested).toBe(true);
    expect(by("task:mail").nested).toBe(false);
    expect(by("plan:p1").nested).toBe(false);
    expect(by("occ:lunch@2026-12-03").nested).toBe(false);
  });

  it("marks past and current by the clock", () => {
    const later = buildDayItems(input({ nowMs: atMin(TODAY, 12 * 60 + 40) }));
    const by = (k: string) => later.find((x) => x.key === k)!;
    expect(by("plan:p1").past).toBe(true);
    expect(by("occ:werk@2026-12-03").current).toBe(true);
    expect(by("occ:lunch@2026-12-03").current).toBe(true);
    expect(by("occ:run@2026-12-03").past).toBe(false);
  });

  it("drops a dismissed plan and hides bedtime without wind-down", () => {
    const x = buildDayItems(input({ plan: { ...plan, status: "dismissed" }, settings: { wake: "07:00", sleep: "22:45", winddown: { enabled: false, remind: false } } }));
    expect(x.some((i) => i.kind === "plan" || i.kind === "break")).toBe(false);
    expect(x.some((i) => i.kind === "sleep")).toBe(false);
    // The planned task is no longer in the plan, but it has no time: it does not appear.
    expect(x.some((i) => i.ref.taskId === "offerte")).toBe(false);
  });
});

describe("nextItemKey", () => {
  const items = buildDayItems(input());
  it("finds the item a suggestion points at", () => {
    expect(nextItemKey(items, { id: "task:offerte", taskId: "offerte", occurrenceKey: null, stepId: null })).toBe("plan:p1");
    expect(nextItemKey(items, { id: "prep:run@2026-12-03:kleding", taskId: null, occurrenceKey: "run@2026-12-03", stepId: "kleding" })).toBe("prep:run@2026-12-03:kleding");
    expect(nextItemKey(items, { id: "soon:werk@2026-12-03", taskId: null, occurrenceKey: "werk@2026-12-03", stepId: null })).toBe("occ:werk@2026-12-03");
    expect(nextItemKey(items, { id: "task:los", taskId: "los", occurrenceKey: null, stepId: null })).toBeNull();
    expect(nextItemKey(items, null)).toBeNull();
  });
});

describe("dialModel", () => {
  const items = buildDayItems(input());
  const model = dialModel(items, { sleep: "22:45", wake: "07:00", nextKey: "plan:p1" });

  it("flattens overlaps: the one-off lunch splits Werk; the sleep window runs to 24:00", () => {
    expect(model.arcs.map((a) => [a.title, a.from, a.to, a.color])).toEqual([
      ["Werk", 540, 750, "#7AA2FF"],
      ["Lunch met Sanne", 750, 795, "#FFB648"],
      ["Werk", 795, 1020, "#7AA2FF"],
      ["Hardlopen", 1110, 1170, "#4BE3B0"],
      ["Naar bed", 1365, 1440, "#B9A6FF"],
    ]);
    expect(new Set(model.arcs.map((a) => a.key)).size).toBe(model.arcs.length);
  });

  it("puts tasks (accent) and prep steps (accent 2) on dots and marks the suggestion", () => {
    expect(model.dots.map((d) => [d.title, d.at, d.tone, !!d.next])).toEqual([
      ["Offerte afronden", 495, "accent", true],
      ["Mail aan team", 1035, "accent", false],
      ["Sportkleding klaarleggen", 1050, "accent2", false],
      ["Tas inpakken", 1230, "accent2", false],
    ]);
  });

  it("among equals the later start wins; anything beats the sleep window; clamps to 06–24", () => {
    const a = occ("a", "routine", "Vroeg", "05:00", "08:00", "#111111");
    const b = occ("b", "routine", "Later", "07:00", "09:00", "#222222");
    const c = occ("c", "once", "Feest", "22:00", "01:00", "#333333");
    const x = buildDayItems(input({ occToday: [a, b, c], occ2: [a, b, c], plan: null, tasks: {} }));
    const m2 = dialModel(x, { sleep: "22:45", wake: "07:00" });
    expect(m2.arcs.map((g) => [g.title, g.from, g.to])).toEqual([
      ["Vroeg", 360, 420],
      ["Later", 420, 540],
      ["Feest", 1320, 1440],
    ]);
  });
});

describe("dialGeometry (SPEC §6a reference, phone)", () => {
  const items = buildDayItems(input({ plan: null, tasks: {}, occ2: [werk, lunch, run], occToday: [werk, lunch, run] }));
  const model = dialModel(items, { sleep: "22:45", wake: "07:00" });
  const g = dialGeometry(model, 8 * 60 + 12, "phone");

  it("reproduces the reference paths", () => {
    expect(g.track).toBe("M 77.00 238.19 A 118 118 0 1 1 195.00 238.19");
    expect(g.elapsed).toBe("M 77.00 238.19 A 118 118 0 0 1 27.65 182.74");
    expect(g.arcs.map((a) => a.d)).toEqual([
      "M 18.60 147.92 A 118 118 0 0 1 51.31 53.83",
      "M 64.22 42.34 A 118 118 0 0 1 71.10 37.45",
      "M 86.19 29.03 A 118 118 0 0 1 193.45 32.93",
      "M 240.70 81.57 A 118 118 0 0 1 247.44 97.19",
      "M 221.78 217.03 A 118 118 0 0 1 202.33 233.60",
    ]);
    expect(g.labels).toEqual([
      { x: 92, y: 212.2, l: "06" },
      { x: 49.3, y: 151.3, l: "09" },
      { x: 68.6, y: 79.4, l: "12" },
      { x: 136, y: 48, l: "15" },
      { x: 203.4, y: 79.4, l: "18" },
      { x: 222.7, y: 151.3, l: "21" },
      { x: 180, y: 212.2, l: "24" },
    ]);
    expect([g.sat.x, g.sat.y]).toEqual([27.7, 182.7]);
    // The prep step at 17:30 sits at r 102.
    expect(g.dots.map((d) => [d.x, d.y, d.tone])).toEqual([[203.8, 59.8, "accent2"]]);
  });

  it("parks the satellite at the ends and draws short blocks as dots", () => {
    expect(dialGeometry(model, 5 * 60, "phone").elapsed).toBeNull();
    const early = dialGeometry(model, 5 * 60, "phone").sat;
    expect([early.x, early.y]).toEqual([77, 238.2]);
    const late = dialGeometry(model, 1439 + 60, "phone").sat;
    expect([late.x, late.y]).toEqual([195, 238.2]);
    const short = occ("kort", "once", "Kort", "10:00", "10:20", "#FFB648");
    const m2 = dialModel(buildDayItems(input({ occToday: [short], occ2: [short], plan: null, tasks: {} })), { sleep: "23:59" });
    const g2 = dialGeometry(m2, 600, "laptop");
    expect(g2.arcs[0].d).toBeNull();
    expect(g2.labels).toEqual([]);
    expect(g2.r).toBe(80);
  });
});

describe("labels", () => {
  it("writes a Dutch dial label ending with the time", () => {
    const items = buildDayItems(input({ plan: null, tasks: {}, occ2: [werk, lunch, run], occToday: [werk, lunch, run] }));
    const model = dialModel(items, { sleep: "22:45", wake: "07:00" });
    expect(dialLabel(model, 492, "45 min vrij")).toBe(
      "Dagwijzer van 06:00 tot 24:00: Werk 09:00 tot 12:30, Lunch met Sanne 12:30 tot 13:15, Werk 13:15 tot 17:00, Hardlopen 18:30 tot 19:30, naar bed 22:45, voorbereiding Sportkleding klaarleggen om 17:30. Nu is het 08:12, 45 min vrij.",
    );
    expect(dialLabel({ arcs: [], dots: [], from: 360, to: 1440 }, 600, null)).toBe("Dagwijzer van 06:00 tot 24:00: nog niets gepland. Nu is het 10:00.");
  });

  it("formats the free time", () => {
    expect(freeLabel(null)).toBe("Rest van de dag vrij");
    expect(freeLabel(0)).toBe("Nu bezet");
    expect(freeLabel(45)).toBe("45 min vrij");
    expect(freeLabel(150)).toBe("2 u 30 min vrij");
  });
});

describe("daylight saving time (Europe/Amsterdam)", () => {
  // Both DST days: wall-clock minutes, not milliseconds since local midnight (an hour off after 02:00/03:00).
  const tz = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "Europe/Amsterdam";
  });
  afterAll(() => {
    process.env.TZ = tz;
  });

  for (const day of ["2027-03-28", "2026-10-25"]) {
    it(`${day}: now, block ends and prep steps use the time the clock shows`, () => {
      const now = atMin(day, 10 * 60); // 10:00 local
      expect(new Date(now).getHours()).toBe(10); // the zone really has DST on this day
      expect(minOfDay(now)).toBe(600);
      const werk = occ("werk", "routine", "Werk", "09:00", "17:00", "#7AA2FF", {}, day);
      const run = occ("run", "once", "Hardlopen", "18:30", "19:30", "#3DDC97", { prep: [{ id: "p", title: "Schoenen klaarzetten", offsetMin: 60, remind: false }] }, day);
      const items = buildDayItems(input({ nowMs: now, today: day, occ2: [werk, run], occToday: [werk, run], plan: null, tasks: {} }));
      const w = items.find((x) => x.key === `occ:werk@${day}`)!;
      expect([w.startMin, w.endMin]).toEqual([540, 1020]);
      expect(w.current).toBe(true);
      const prep = items.find((x) => x.kind === "prep")!;
      expect(prep.startMin).toBe(17 * 60 + 30);
    });
  }
});
