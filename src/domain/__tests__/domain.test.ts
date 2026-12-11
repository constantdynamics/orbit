import { describe, expect, it } from "vitest";
import { agendaReminders, conflicts, freeIntervals, occurrencesBetween, occurrencesOn, type AgendaSource } from "../agenda";
import { addDays, addMonths, at, diffDays, isoWeek, startOfWeek, weekdayOf } from "../dates";
import { migrateV1 } from "../migrate-v1";
import { nextSteps } from "../next";
import { proposeDayPlan } from "../planner";
import { defaultCategories, defaultSettings, SEED_TIME } from "../seed";
import { nextDue, smartList, smartListOf } from "../tasks";
import type { Moment, MomentException, Task } from "../types";

const meta = (id: string) => ({ id, createdAt: SEED_TIME, updatedAt: SEED_TIME, deletedAt: null });
const routine = (id: string, p: Partial<Extract<Moment, { kind: "routine" }>>): Moment => ({
  ...meta(id), kind: "routine", title: id, categoryId: "cat-werk", icon: null, color: null, start: "09:00", end: "17:00",
  allDay: false, notes: "", prep: [], remindAtStart: false, weekdays: [0, 1, 2, 3, 4], from: null, until: null, ...p,
});
const once = (id: string, p: Partial<Extract<Moment, { kind: "once" }>>): Moment => ({
  ...meta(id), kind: "once", title: id, categoryId: null, icon: null, color: null, start: "15:00", end: "16:00",
  allDay: false, notes: "", prep: [], remindAtStart: true, date: "2026-12-03", ...p,
});
const task = (id: string, p: Partial<Task>): Task => ({
  ...meta(id), title: id, notes: "", listId: null, priority: null, due: null, dueTime: null, estimateMin: null,
  energy: null, recurrence: null, checklist: [], doneAt: null, order: 1, ...p,
});
const src = (moments: Moment[], exceptions: MomentException[] = []): AgendaSource => ({
  moments: Object.fromEntries(moments.map((m) => [m.id, m])),
  exceptions: Object.fromEntries(exceptions.map((e) => [e.id, e])),
  categories: defaultCategories(),
  prepChecks: {},
});

describe("dates", () => {
  it("weekday/startOfWeek/isoWeek", () => {
    expect(weekdayOf("2026-12-03")).toBe(3);
    expect(weekdayOf("2026-12-07")).toBe(0);
    expect(startOfWeek("2026-12-06")).toBe("2026-11-30");
    expect(isoWeek("2026-12-03")).toBe(49);
    expect(isoWeek("2027-01-01")).toBe(53);
  });
  it("DST-safe day math", () => {
    expect(addDays("2026-03-28", 2)).toBe("2026-03-30");
    expect(diffDays("2026-10-26", "2026-10-24")).toBe(2);
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
  });
});

describe("agenda", () => {
  it("expands routines on weekdays only", () => {
    const occ = occurrencesBetween(src([routine("werk", {})]), "2026-11-30", "2026-12-06");
    expect(occ.map((o) => o.date)).toEqual(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
  });
  it("skip and move exceptions", () => {
    const ex: MomentException[] = [
      { ...meta("e1"), momentId: "werk", date: "2026-12-01", skip: true, change: null },
      { ...meta("e2"), momentId: "werk", date: "2026-12-04", skip: false, change: { date: "2026-12-05", start: "10:00" } },
    ];
    const occ = occurrencesBetween(src([routine("werk", {})], ex), "2026-11-30", "2026-12-06");
    expect(occ.map((o) => `${o.date} ${o.start}`)).toEqual([
      "2026-11-30 09:00", "2026-12-02 09:00", "2026-12-03 09:00", "2026-12-05 10:00",
    ]);
    expect(occ[3].key).toBe("werk@2026-12-04");
    expect(occ[3].changed).toBe(true);
  });
  it("overnight end and conflicts", () => {
    const s = src([routine("slaap", { start: "23:00", end: "07:00", weekdays: [3] }), once("x", { start: "23:30", end: "23:45" })]);
    const occ = occurrencesOn(s, "2026-12-03");
    const slaap = occ.find((o) => o.momentId === "slaap")!;
    expect(slaap.endMs - slaap.startMs).toBe(8 * 3600_000);
    expect(conflicts(occ).size).toBe(2);
  });
  it("prep + start reminders", () => {
    const m = once("run", { start: "19:00", end: "20:00", prep: [{ id: "p1", title: "Tas inpakken", offsetMin: 60, remind: true }] });
    const occ = occurrencesOn(src([m]), "2026-12-03");
    const r = agendaReminders(occ, at("2026-12-03", "12:00"), at("2026-12-04", "12:00"), { prep: true, start: true });
    expect(r.map((x) => `${x.kind} ${new Date(x.atMs).getHours()}`)).toEqual(["prep 18", "start 19"]);
    expect(r[0].body).toBe("run over 1 u (19:00)");
  });
  it("free intervals", () => {
    const occ = occurrencesOn(src([once("a", { start: "10:00", end: "11:00" })]), "2026-12-03");
    const f = freeIntervals(occ, at("2026-12-03", "09:00"), at("2026-12-03", "12:00"));
    expect(f.length).toBe(2);
  });
});

describe("tasks", () => {
  it("smart lists partition by date", () => {
    expect(smartListOf({ due: null }, "2026-12-03")).toBe("ooit");
    expect(smartListOf({ due: "2026-12-01" }, "2026-12-03")).toBe("vandaag");
    expect(smartListOf({ due: "2026-12-05" }, "2026-12-03")).toBe("binnenkort");
    const g = smartList({ a: task("a", { due: "2026-12-01" }), b: task("b", { due: "2026-12-03" }) }, "vandaag", "2026-12-03");
    expect(g.map((x) => x.id)).toEqual(["late", "today"]);
  });
  it("recurrence next due", () => {
    expect(nextDue({ freq: "daily", interval: 1 }, "2026-11-28", "2026-12-03")).toBe("2026-12-04");
    expect(nextDue({ freq: "weekly", interval: 1, byWeekday: [0, 3] }, "2026-12-03", "2026-12-03")).toBe("2026-12-07");
    expect(nextDue({ freq: "weekly", interval: 2, byWeekday: [3] }, "2026-12-03", "2026-12-03")).toBe("2026-12-17");
    expect(nextDue({ freq: "weekdays", interval: 1 }, "2026-12-04", "2026-12-04")).toBe("2026-12-07");
    expect(nextDue({ freq: "monthly", interval: 1 }, "2026-12-31", "2026-12-31")).toBe("2027-01-31");
  });
});

describe("planner", () => {
  it("fills free time, keeps fixed tasks, adds breaks", () => {
    const occ = occurrencesOn(src([once("lunch", { start: "12:00", end: "13:00" })]), "2026-12-03");
    let n = 0;
    const res = proposeDayPlan(
      {
        date: "2026-12-03",
        nowMs: at("2026-12-03", "08:50"),
        occurrences: occ,
        tasks: [
          task("call", { due: "2026-12-03", dueTime: "14:00", estimateMin: 30 }),
          task("a", { due: "2026-12-03", priority: 1, estimateMin: 60 }),
          task("b", { due: "2026-12-02", estimateMin: 60 }),
          task("c", { due: "2026-12-03", estimateMin: 30 }),
        ],
        settings: defaultSettings,
      },
      () => `i${n++}`,
    );
    const rows = res.items.map((i) => `${i.start} ${i.kind} ${i.title}`);
    // No stretch of work longer than 90 minutes: a break goes between a and b.
    expect(rows).toEqual(["09:00 task a", "10:00 break Pauze", "10:10 task b", "11:10 task c", "14:00 task call"]);
    expect(res.overflow).toEqual([]);
  });
});

describe("next", () => {
  const base = { lists: {}, dayPlan: null, settings: defaultSettings };
  it("prep due beats tasks", () => {
    const m = once("run", { start: "19:00", end: "20:00", prep: [{ id: "p1", title: "Tas inpakken", offsetMin: 60, remind: true }] });
    const occ = occurrencesOn(src([m]), "2026-12-03");
    const r = nextSteps({ ...base, nowMs: at("2026-12-03", "18:05"), occurrences: occ, tasks: [task("t", { due: "2026-12-03", priority: 1 })] });
    expect(r.top?.kind).toBe("prep");
    expect(r.alternatives[0].kind).toBe("task");
  });
  it("overdue high-priority task that fits", () => {
    const r = nextSteps({
      ...base,
      nowMs: at("2026-12-03", "10:00"),
      occurrences: [],
      tasks: [task("late", { due: "2026-12-01", priority: 1, estimateMin: 20 }), task("today", { due: "2026-12-03" })],
    });
    expect(r.top?.title).toBe("late");
    expect(r.top?.reason).toContain("2 dagen te laat");
    expect(r.top?.minutes).toBe(20);
  });
  it("free time when nothing to do", () => {
    const r = nextSteps({ ...base, nowMs: at("2026-12-03", "15:00"), occurrences: [], tasks: [] });
    expect(r.top?.kind).toBe("free");
  });
  it("at night the next step is sleep, also with tasks due", () => {
    const tasks = [task("t", { due: "2026-12-03", priority: 1 })];
    for (const t of ["04:19", "23:30"]) {
      const r = nextSteps({ ...base, nowMs: at("2026-12-03", t), occurrences: [], tasks });
      expect(r.top?.kind).toBe("sleep");
      expect(r.context.night).toBe(true);
      expect(r.context.freeMin).toBeNull();
      expect(r.alternatives[0]?.kind).toBe("task");
    }
    const evening = nextSteps({ ...base, nowMs: at("2026-12-03", "21:00"), occurrences: [], tasks });
    expect(evening.context.night).toBe(false);
    expect(evening.top?.kind).toBe("task");
  });
  it("container moment boosts matching list", () => {
    const occ = occurrencesOn(src([routine("Werk", {})]), "2026-12-03");
    const lists = { w: { ...meta("w"), name: "Werk", icon: "briefcase", color: null, kind: "tasks" as const, order: 1 } };
    const r = nextSteps({
      ...base,
      lists,
      nowMs: at("2026-12-03", "10:00"),
      occurrences: occ,
      tasks: [task("prive", { due: "2026-12-03", priority: 2 }), task("werk", { due: "2026-12-03", listId: "w" })],
    });
    expect(r.top?.title).toBe("werk");
  });
});

describe("migrateV1", () => {
  it("maps tasks, blocks, activities and skips demo", () => {
    const res = migrateV1(
      {
        tasks: [
          { id: "t1", title: "DEMO: x" },
          { id: "t2", title: "Belasting", priority: "high", deadline: "2026-12-05T10:00:00.000Z", timeslot: "09:30", recurring: "weekly", subtasks: [{ title: "Bonnetjes", completed: true }] },
        ],
        habits: [{}, {}],
        weekPlanner: {
          categories: [{ id: "wc-werk", name: "Werk", color: "#7c5cff", icon: "💼" }, { id: "wc-papa", name: "Papadag", color: "#ec4899", icon: "🧸" }],
          blocks: [
            { id: "b1", day: 2, start: "09:00", end: "17:30", title: "Papadag", categoryId: "wc-papa", icon: "🧸", allDay: true, recurring: true, demo: true },
            { id: "b2", day: 0, start: "09:00", end: "12:00", title: "DEMO: Werk", categoryId: "wc-werk", demo: true },
          ],
        },
        weekPlan: { activities: [{ id: "a1", activity: "hardlopen", dayIndex: 1, startTime: "19:00", durationMinutes: 45, prepSteps: [{ id: "p", label: "Kleding klaarleggen", offsetMinutes: 60 }] }] },
        settings: { theme: { accent: "#6c63ff", accent2: "#ff6584" } },
      },
      new Date(2026, 11, 3, 12),
    )!;
    expect(res.report).toMatchObject({ tasks: 1, moments: 2, skippedDemo: 2, droppedHabits: 2, categories: 1 });
    const t = res.collections.tasks["v1-t2"];
    expect(t).toMatchObject({ priority: 1, due: "2026-12-05", dueTime: "09:30" });
    expect(t.recurrence).toEqual({ freq: "weekly", interval: 1, byWeekday: [5] });
    expect(t.checklist[0]).toMatchObject({ title: "Bonnetjes", done: true });
    const papa = res.collections.moments["v1-b1"];
    expect(papa).toMatchObject({ kind: "routine", weekdays: [2], allDay: true, categoryId: "v1-wc-papa", icon: "baby" });
    const run = res.collections.moments["v1-a1"];
    expect(run).toMatchObject({ title: "Hardlopen", end: "19:45", categoryId: "cat-sport" });
    expect(run.prep[0]).toMatchObject({ title: "Kleding klaarleggen", offsetMin: 60, remind: true });
    expect(res.collections.meta.settings.theme.palette).toBe("aurora");
  });
  it("rejects garbage", () => {
    expect(migrateV1(null)).toBeNull();
    expect(migrateV1({ foo: 1 })).toBeNull();
  });
});
