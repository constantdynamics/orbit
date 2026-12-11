// "Zo meteen" reminders (countdown.leadMin before timed tasks and appointments), shared by
// the web reminders and the Android alarms.
import { describe, expect, it } from "vitest";
import { at } from "@/domain/dates";
import { emptyCollections, SEED_TIME } from "@/domain/seed";
import type { Collections, Moment, Task } from "@/domain/types";
import { buildReminders } from "../snapshot";

const meta = (id: string) => ({ id, createdAt: SEED_TIME, updatedAt: SEED_TIME, deletedAt: null });
const task = (id: string, p: Partial<Task>): Task => ({
  ...meta(id), title: id, notes: "", listId: null, priority: null, due: null, dueTime: null, estimateMin: null,
  energy: null, recurrence: null, checklist: [], doneAt: null, order: 1, ...p,
});
const once = (id: string, p: Partial<Extract<Moment, { kind: "once" }>>): Moment => ({
  ...meta(id), kind: "once", title: id, categoryId: null, icon: null, color: null, start: "15:00", end: "16:00",
  allDay: false, notes: "", prep: [], remindAtStart: true, date: "2026-12-08", ...p,
});

function db(edit: (d: Collections) => void = () => {}): Collections {
  const d = emptyCollections();
  d.meta.settings = { ...d.meta.settings, notify: { ...d.meta.settings.notify, enabled: true } };
  d.tasks = { t: task("t", { title: "Bellen", due: "2026-12-08", dueTime: "14:30" }) };
  d.moments = { m: once("m", { title: "Tandarts" }), r: once("r", { title: "Zonder melding", start: "16:00", end: "17:00", remindAtStart: false }) };
  edit(d);
  return d;
}

const now = at("2026-12-08", "12:00");
const soon = (d: Collections, t = now) => buildReminders(d, t).filter((r) => r.kind === "soon");

describe("zo meteen", () => {
  it("fires leadMin before timed tasks and appointments with a start reminder", () => {
    const list = soon(db());
    expect(list.map((r) => [r.id, r.atMs, r.startMs, r.body])).toEqual([
      ["soon:task:t", at("2026-12-08", "14:20"), at("2026-12-08", "14:30"), "Begint over 10 min, om 14:30"],
      ["soon:m@2026-12-08", at("2026-12-08", "14:50"), at("2026-12-08", "15:00"), "Begint over 10 min, om 15:00"],
    ]);
    expect(list[0].taskId).toBe("t");
  });

  it("follows the settings", () => {
    expect(soon(db((d) => (d.meta.settings.countdown = { ...d.meta.settings.countdown, notify: false })))).toEqual([]);
    expect(soon(db((d) => (d.meta.settings.notify = { ...d.meta.settings.notify, enabled: false })))).toEqual([]);
    const lead = soon(db((d) => (d.meta.settings.countdown = { ...d.meta.settings.countdown, leadMin: 30 })));
    expect(lead[0].atMs).toBe(at("2026-12-08", "14:00"));
    expect(lead[0].body).toBe("Begint over 30 min, om 14:30");
  });

  it("skips what already started, is done, or would fire in the past", () => {
    expect(soon(db(), at("2026-12-08", "14:25")).map((r) => r.id)).toEqual(["soon:m@2026-12-08"]);
    expect(soon(db((d) => (d.tasks.t = { ...d.tasks.t, doneAt: SEED_TIME }))).map((r) => r.id)).toEqual(["soon:m@2026-12-08"]);
  });

  it("is left out when a prep step already fires at that moment", () => {
    const d = db((x) => (x.moments.m = once("m", { title: "Tandarts", prep: [{ id: "p", title: "Vertrekken", offsetMin: 10, remind: true }] })));
    expect(soon(d).map((r) => r.id)).toEqual(["soon:task:t"]);
  });
});
