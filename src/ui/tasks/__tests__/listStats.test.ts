import { describe, expect, it } from "vitest";
import type { Task, TaskList } from "../../../domain/types";
import { ACCENT_PLANET, listStats, planetLabel, SMART_PLANETS } from "../listStats";

const T0 = "2026-12-01T08:00:00.000Z";
const meta = (id: string) => ({ id, createdAt: T0, updatedAt: T0, deletedAt: null as string | null });
const task = (id: string, p: Partial<Task> = {}): Task => ({
  ...meta(id), title: id, notes: "", listId: null, priority: null, due: null, dueTime: null, estimateMin: null,
  energy: null, recurrence: null, checklist: [], doneAt: null, order: 1, ...p,
});
const list = (id: string, p: Partial<TaskList> = {}): TaskList => ({
  ...meta(id), name: id, icon: "tag", color: null, kind: "tasks", order: 1, ...p,
});
const rec = <X extends { id: string }>(xs: X[]) => Object.fromEntries(xs.map((x) => [x.id, x]));

const TODAY = "2026-12-03";
// doneAt timestamps are "<DateKey>T…": the date part is the local day in these tests.
const dateOf = (iso: string) => iso.slice(0, 10);

const LISTS = rec([
  list("werk", { name: "Werk", color: "#7AA2FF", order: 2 }),
  list("prive", { name: "Privé", color: "#FF8FB8", order: 1 }),
  list("boodschappen", { name: "Boodschappen", color: null, kind: "shopping", order: 3, icon: "shopping-cart" }),
  list("oud", { name: "Oud", order: 0, deletedAt: T0 }),
]);

describe("listStats", () => {
  it("returns the three smart planets with fixed colours and rings", () => {
    const { smart } = listStats({}, {}, TODAY, dateOf);
    expect(smart.map((s) => s.id)).toEqual(["vandaag", "binnenkort", "ooit"]);
    expect(smart.map((s) => s.color)).toEqual(["#FFB648", "#7CC4FF", "#B9A6FF"]);
    expect(smart.every((s) => s.ring && s.kind === "smart")).toBe(true);
    expect(smart.every((s) => s.open === 0 && s.overdue === 0 && s.done === 0)).toBe(true);
    expect(SMART_PLANETS.map((s) => s.name)).toEqual(["Vandaag", "Binnenkort", "Ooit"]);
  });

  it("lists live own lists in order, without ring, null colour as the accent", () => {
    const { own } = listStats({}, LISTS, TODAY, dateOf);
    expect(own.map((l) => l.id)).toEqual(["prive", "werk", "boodschappen"]);
    expect(own.map((l) => l.color)).toEqual(["#FF8FB8", "#7AA2FF", ACCENT_PLANET]);
    expect(own.map((l) => l.kind)).toEqual(["tasks", "tasks", "shopping"]);
    expect(own.some((l) => l.ring)).toBe(false);
  });

  it("counts open tasks per smart list, overdue included in Vandaag", () => {
    const tasks = rec([
      task("late", { due: "2026-12-01" }),
      task("today", { due: TODAY }),
      task("tomorrow", { due: "2026-12-04" }),
      task("someday"),
      task("deleted", { due: TODAY, deletedAt: T0 }),
    ]);
    const { smart } = listStats(tasks, {}, TODAY, dateOf);
    const by = Object.fromEntries(smart.map((s) => [s.id, s]));
    expect(by.vandaag.open).toBe(2);
    expect(by.vandaag.overdue).toBe(1);
    expect(by.binnenkort.open).toBe(1);
    expect(by.ooit.open).toBe(1);
  });

  it("counts open, overdue and done-today per own list; ignores deleted lists and other days", () => {
    const tasks = rec([
      task("w1", { listId: "werk", due: "2026-12-02" }),
      task("w2", { listId: "werk" }),
      task("w3", { listId: "werk", doneAt: `${TODAY}T09:30:00` }),
      task("w4", { listId: "werk", doneAt: "2026-12-02T21:00:00" }),
      task("p1", { listId: "prive", doneAt: `${TODAY}T07:00:00` }),
      task("p2", { listId: "prive", doneAt: `${TODAY}T08:00:00`, deletedAt: T0 }),
      task("o1", { listId: "oud" }),
      task("x1", { doneAt: `${TODAY}T10:00:00` }),
    ]);
    const { smart, own } = listStats(tasks, LISTS, TODAY, dateOf);
    const by = Object.fromEntries(own.map((l) => [l.id, l]));
    expect(by.werk).toMatchObject({ open: 2, overdue: 1, done: 1 });
    expect(by.prive).toMatchObject({ open: 0, overdue: 0, done: 1 });
    expect(by.boodschappen).toMatchObject({ open: 0, overdue: 0, done: 0 });
    expect(by.oud).toBeUndefined();
    // Vandaag's done = everything completed today (w3, p1, x1), like the "Vandaag gedaan" section.
    const sv = smart.find((s) => s.id === "vandaag")!;
    expect(sv.done).toBe(3);
    expect(smart.find((s) => s.id === "binnenkort")!.done).toBe(0);
    expect(smart.find((s) => s.id === "ooit")!.done).toBe(0);
    // Open tasks in a deleted list still count in the smart lists.
    expect(smart.find((s) => s.id === "ooit")!.open).toBe(2);
  });

  it("uses dateOf for the local day of doneAt", () => {
    const tasks = rec([task("late-night", { listId: "werk", doneAt: "2026-12-02T23:30:00.000Z" })]);
    const amsterdam = (iso: string) => (iso.startsWith("2026-12-02T23") ? "2026-12-03" : iso.slice(0, 10));
    expect(listStats(tasks, LISTS, TODAY, amsterdam).own.find((l) => l.id === "werk")!.done).toBe(1);
    expect(listStats(tasks, LISTS, TODAY, dateOf).own.find((l) => l.id === "werk")!.done).toBe(0);
  });
});

describe("planetLabel", () => {
  it("starts with the name and spells out the counts", () => {
    expect(planetLabel({ name: "Binnenkort", open: 3, overdue: 0, done: 0 })).toBe("Binnenkort, 3 open");
    expect(planetLabel({ name: "Vandaag", open: 2, overdue: 1, done: 4 })).toBe("Vandaag, 2 open, 1 te laat, 4 vandaag gedaan");
  });
});
