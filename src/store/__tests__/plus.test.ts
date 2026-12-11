// Orbit 2.2 store side: the new collections survive load/normalize/housekeep, and the
// week-closing, spaarpot and note actions behave (the real actions on the app store).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { weekKey } from "@/domain/dates";
import { bankBalance } from "@/domain/goals";
import { emptyCollections } from "@/domain/seed";
import type { Collections, Goal, WeekResult } from "@/domain/types";
import { MemoryStorage } from "@/sync/testing/memoryStorage";
import { housekeep, normalizeDb } from "../persist";

const DAY = 86_400_000;
const storage = new MemoryStorage();

beforeAll(() => {
  vi.stubGlobal("localStorage", storage);
});
afterAll(() => {
  vi.unstubAllGlobals();
});

describe("normalizeDb and housekeep for the 2.2 collections", () => {
  it("fills in missing collections and keeps unknown fields of docs and settings", () => {
    const raw = emptyCollections() as unknown as Record<string, unknown>;
    delete raw.notes;
    delete raw.weeks;
    (raw.goals as Record<string, unknown>) = { g: { id: "g", week: "2026-W50", title: "Sporten", extra: 1 } };
    const db = normalizeDb(raw as Partial<Collections>);
    expect(db.notes).toEqual({});
    expect(db.weeks).toEqual({});
    expect(db.goals.g).toMatchObject({ extra: 1 });
    expect(db.meta.settings.goals.minimum).toBe(60);
  });

  it("keeps closed weeks and purchases (they make up the spaarpot); prunes goals of long-closed weeks only", () => {
    const now = Date.parse("2026-12-08T10:00:00.000Z");
    const old = new Date(now - 90 * DAY).toISOString();
    const db = emptyCollections();
    const g = (id: string, week: string): Goal => ({ id, createdAt: old, updatedAt: old, deletedAt: null, week, title: id, kind: "check", target: 1, done: 1, points: 10, order: 1 });
    db.goals = { closed: g("closed", "2026-W30"), open: g("open", "2026-W31") };
    db.weeks = { "2026-W30": { id: "2026-W30", createdAt: old, updatedAt: old, deletedAt: null, week: "2026-W30", banked: 10 } as WeekResult };
    db.purchases = { p: { id: "p", createdAt: old, updatedAt: old, deletedAt: null, rewardId: null, title: "Boek", cost: 5 } };
    const out = housekeep(db, new Set(), now, false);
    expect(Object.keys(out.goals)).toEqual(["open"]); // W31 was never closed: kept until it is
    expect(out.weeks["2026-W30"]).toBeDefined();
    expect(out.purchases.p).toBeDefined();
    expect(bankBalance(out.weeks, out.purchases)).toBe(5);
  });
});

describe("actions", () => {
  it("close a finished week once, bank it, and let the spaarpot buy and refund", async () => {
    const { actions } = await import("../actions");
    const { store } = await import("../instance");
    store.hydrate(emptyCollections());
    const thisWeek = weekKey("2026-12-08");
    expect(actions.addGoal("2026-W49", { title: "Sporten", kind: "count", target: 3, points: 30 })).not.toBeNull();
    const g = Object.values(store.getState().db.goals)[0];
    actions.stepGoal(g.id, 1);
    actions.stepGoal(g.id, 1);
    actions.addGoal("2026-W49", { title: "Aangifte", kind: "check", target: 1, points: 10 });
    const check = Object.values(store.getState().db.goals).find((x) => x.title === "Aangifte")!;
    actions.stepGoal(check.id, 1);

    expect(actions.closeWeeks("2026-12-08")).toEqual(["2026-W49"]);
    const w = store.getState().db.weeks["2026-W49"];
    expect(w).toMatchObject({ earned: 30, total: 40, percent: 75, tier: "brons", banked: 30 });
    // Later edits do not change it, and it is never closed twice.
    actions.stepGoal(g.id, 1);
    expect(actions.closeWeeks("2026-12-09")).toEqual([]);
    expect(store.getState().db.weeks["2026-W49"]).toEqual(w);

    // "Neem vorige week over" for the current week.
    expect(actions.copyLastWeek(thisWeek)).toBe(2);
    expect(actions.copyLastWeek(thisWeek)).toBe(0);
    const copied = Object.values(store.getState().db.goals).filter((x) => x.week === thisWeek);
    expect(copied.map((x) => [x.title, x.done])).toEqual([["Sporten", 0], ["Aangifte", 0]]);

    // Spaarpot: 30 points.
    const r = actions.addReward("Bioscoop", 25)!;
    const big = actions.addReward("Weekendje weg", 500)!;
    expect(actions.buyReward(big.id)).toBeNull();
    const p = actions.buyReward(r.id)!;
    expect(p).toMatchObject({ title: "Bioscoop", cost: 25, rewardId: r.id });
    const db = store.getState().db;
    expect(bankBalance(db.weeks, db.purchases)).toBe(5);
    expect(actions.buyReward(r.id)).toBeNull(); // not enough left
    actions.refundPurchase(p.id);
    expect(bankBalance(store.getState().db.weeks, store.getState().db.purchases)).toBe(30);
  });

  it("turn a note into a task with one tap (linked, not twice)", async () => {
    const { actions } = await import("../actions");
    const { store } = await import("../instance");
    store.hydrate(emptyCollections());
    const n = actions.addNote("  morgen 9:00 garage bellen\nvragen naar de APK  ", "voice")!;
    expect(n).toMatchObject({ text: "morgen 9:00 garage bellen\nvragen naar de APK", source: "voice", taskId: null });
    const t = actions.noteToTask(n.id)!;
    expect(t).toMatchObject({ title: "Garage bellen", notes: "vragen naar de APK", dueTime: "09:00" });
    expect(store.getState().db.notes[n.id].taskId).toBe(t.id);
    expect(actions.noteToTask(n.id)!.id).toBe(t.id);
    expect(Object.keys(store.getState().db.tasks)).toHaveLength(1);
  });

  it("save a tidy suggestion as a note, task or appointment", async () => {
    const { actions } = await import("../actions");
    const { store } = await import("../instance");
    store.hydrate(emptyCollections());
    expect(actions.saveSuggestion({ text: "Tandarts om 14:00.", kind: "appointment", title: "Tandarts", date: "2026-12-09", time: "14:00", endTime: null }, "voice")).toMatchObject({ kind: "appointment" });
    const m = Object.values(store.getState().db.moments)[0];
    expect(m).toMatchObject({ kind: "once", title: "Tandarts", date: "2026-12-09", start: "14:00", end: "15:00", remindAtStart: true, notes: "Tandarts om 14:00." });
    expect(actions.saveSuggestion({ text: "Melk halen.", kind: "task", title: "Melk halen", date: null, time: null, endTime: null }, "typed")).toMatchObject({ kind: "task" });
    expect(Object.values(store.getState().db.tasks)[0]).toMatchObject({ title: "Melk halen", notes: "Melk halen.", due: null });
    expect(actions.saveSuggestion({ text: "Een idee.", kind: "note", title: null, date: null, time: null, endTime: null }, "voice")).toMatchObject({ kind: "note" });
    expect(Object.values(store.getState().db.notes)[0]).toMatchObject({ text: "Een idee.", source: "voice" });
  });
});
