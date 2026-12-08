// Orbit 2.2: weekdoelen (score, tiers, minimum, spaarpot, purchases), countdown, notes.
import { describe, expect, it } from "vitest";
import { countdown, countdownAt, countdownColor, minutesLabel, soonAt } from "../countdown";
import { addWeeks, at, isWeekKey, weekKey, weekStart } from "../dates";
import { bankBalance, canBuy, closeWeek, copyGoals, goalProgress, goalsOfWeek, scoreGoals, tierFor, weeksToClose } from "../goals";
import { noteSource, noteToTask, parseTidy } from "../notes";
import { defaultSettings, normalizeCountdownPrefs, normalizeGoalPrefs, normalizeSettings, SEED_TIME } from "../seed";
import type { Goal, GoalPrefs, Purchase, WeekResult } from "../types";

const meta = (id: string) => ({ id, createdAt: SEED_TIME, updatedAt: SEED_TIME, deletedAt: null as string | null });
const goal = (id: string, p: Partial<Goal>): Goal => ({ ...meta(id), week: "2026-W50", title: id, kind: "check", target: 1, done: 0, points: 10, order: 1, ...p });
const prefs: GoalPrefs = { brons: 60, zilver: 80, goud: 100, minimum: 60 };
const byId = <T extends { id: string }>(xs: T[]) => Object.fromEntries(xs.map((x) => [x.id, x]));

describe("ISO week keys", () => {
  it("names weeks by the year of their Thursday", () => {
    expect(weekKey("2026-12-08")).toBe("2026-W50");
    expect(weekKey("2026-12-31")).toBe("2026-W53"); // 2026 has 53 ISO weeks
    expect(weekKey("2027-01-03")).toBe("2026-W53"); // a Sunday in the last week of 2026
    expect(weekKey("2027-01-04")).toBe("2027-W01");
    expect(weekKey("2024-12-30")).toBe("2025-W01"); // a Monday that belongs to the next ISO year
  });
  it("finds the Monday of a week and steps weeks", () => {
    expect(weekStart("2026-W50")).toBe("2026-12-07");
    expect(weekStart("2025-W01")).toBe("2024-12-30");
    expect(addWeeks("2026-W53", 1)).toBe("2027-W01");
    expect(addWeeks("2027-W01", -1)).toBe("2026-W53");
  });
  it("validates keys", () => {
    expect(isWeekKey("2026-W50")).toBe(true);
    expect(isWeekKey("2026-W53")).toBe(true);
    expect(isWeekKey("2025-W53")).toBe(false); // 2025 has 52 weeks
    expect(isWeekKey("2026-W00")).toBe(false);
    expect(isWeekKey("2026-50")).toBe(false);
  });
});

describe("week score", () => {
  it("counts partial count goals pro rata", () => {
    expect(goalProgress({ kind: "count", target: 3, done: 2 })).toBeCloseTo(2 / 3);
    expect(goalProgress({ kind: "count", target: 3, done: 5 })).toBe(1); // capped
    expect(goalProgress({ kind: "check", target: 7, done: 1 })).toBe(1); // a check goal is always 1 time
    const s = scoreGoals([goal("sport", { kind: "count", target: 3, done: 2, points: 30 }), goal("aangifte", { done: 1, points: 10 })], prefs);
    expect(s.earned).toBe(30); // 20 + 10
    expect(s.total).toBe(40);
    expect(s.exact).toBe(75);
    expect(s.percent).toBe(75);
    expect(s.tier).toBe("brons");
    expect(s.reached).toBe(1);
  });
  it("puts tiers on the thresholds (inclusive) without float noise", () => {
    expect(tierFor(59.99, prefs)).toBe("geen");
    expect(tierFor(60, prefs)).toBe("brons");
    expect(tierFor(80, prefs)).toBe("zilver");
    expect(tierFor(100, prefs)).toBe("goud");
    // 3 × ⅓ of a goal is exactly 100%, not 99.999…
    const thirds = [1, 2, 3].map((i) => goal(`g${i}`, { kind: "count", target: 3, done: 3, points: 1 }));
    expect(scoreGoals(thirds, prefs).tier).toBe("goud");
    const s = scoreGoals([goal("a", { kind: "count", target: 3, done: 1, points: 3 }), goal("b", { kind: "count", target: 3, done: 2, points: 3 })], { ...prefs, brons: 50 });
    expect(s.exact).toBe(50);
    expect(s.tier).toBe("brons");
  });
  it("weighs goals equally when no goal has points", () => {
    const s = scoreGoals([goal("a", { points: 0, done: 1 }), goal("b", { points: 0 })], prefs);
    expect(s.total).toBe(0);
    expect(s.exact).toBe(50);
    expect(s.earned).toBe(0);
  });
  it("ignores deleted goals and has no tier without goals", () => {
    const s = scoreGoals([goal("a", { done: 1, deletedAt: "2026-12-08T10:00:00.000Z" })], prefs);
    expect(s.count).toBe(0);
    expect(s.tier).toBe("geen");
    expect(s.earns).toBe(false);
  });
});

describe("closing a week", () => {
  const now = "2026-12-14T08:00:00.000Z";
  it("banks the rounded score when the minimum is met", () => {
    const r = closeWeek([goal("sport", { kind: "count", target: 3, done: 2, points: 10 }), goal("lezen", { done: 1, points: 5 })], prefs, "2026-W50", now);
    // 6.67 + 5 = 11.67 of 15 = 77.8%
    expect(r).toMatchObject({ id: "2026-W50", week: "2026-W50", earned: 12, total: 15, percent: 77, tier: "brons", minimum: 60, banked: 12, closedAt: now });
    expect(r.goals).toEqual([
      { title: "sport", kind: "count", target: 3, done: 2, points: 10, earned: 6.67 },
      { title: "lezen", kind: "check", target: 1, done: 1, points: 5, earned: 5 },
    ]);
  });
  it("banks nothing below the minimum", () => {
    const r = closeWeek([goal("a", { done: 1, points: 5 }), goal("b", { points: 5 })], { ...prefs, minimum: 60 }, "2026-W50", now);
    expect(r.percent).toBe(50);
    expect(r.earned).toBe(5);
    expect(r.banked).toBe(0);
    expect(r.tier).toBe("geen");
  });
  it("closes only past weeks with goals and no result yet", () => {
    const goals = byId([
      goal("old", { week: "2026-W48" }),
      goal("prev", { week: "2026-W49" }),
      goal("prev-gone", { week: "2026-W47", deletedAt: now }),
      goal("now", { week: "2026-W50" }),
    ]);
    const weeks = byId([{ ...closeWeek([], prefs, "2026-W48", now) }]) as Record<string, WeekResult>;
    expect(weeksToClose(goals, weeks, "2026-12-08")).toEqual(["2026-W49"]);
    // Sunday evening still belongs to the week; Monday closes it.
    expect(weeksToClose(goals, weeks, "2026-12-13")).toEqual(["2026-W49"]);
    expect(weeksToClose(goals, weeks, "2026-12-14")).toEqual(["2026-W49", "2026-W50"]);
  });
  it("a stored result does not change when the goals are edited later", () => {
    const goals = [goal("a", { done: 1, points: 10 })];
    const stored = closeWeek(goals, prefs, "2026-W50", now);
    goals[0] = { ...goals[0], done: 0, points: 100 };
    expect(stored.banked).toBe(10);
    expect(weeksToClose(byId(goals), { [stored.id]: stored }, "2026-12-20")).toEqual([]);
  });
});

describe("spaarpot and purchases", () => {
  const week = (id: string, banked: number, deletedAt: string | null = null): WeekResult => ({ ...closeWeek([], prefs, id, SEED_TIME), banked, deletedAt });
  const buy = (id: string, cost: number, deletedAt: string | null = null): Purchase => ({ ...meta(id), rewardId: null, title: id, cost, deletedAt });
  it("is banked points minus live purchases", () => {
    const weeks = byId([week("2026-W48", 40), week("2026-W49", 25), week("2026-W47", 99, "2026-12-01T00:00:00.000Z")]);
    const purchases = byId([buy("bios", 30), buy("refunded", 20, "2026-12-02T00:00:00.000Z")]);
    expect(bankBalance(weeks, purchases)).toBe(35);
  });
  it("can buy only with enough points", () => {
    expect(canBuy(35, 35)).toBe(true);
    expect(canBuy(35, 36)).toBe(false);
    expect(canBuy(10, 0)).toBe(false);
    expect(canBuy(-5, 1)).toBe(false);
  });
});

describe("copy last week's goals", () => {
  it("copies titles, targets and points with progress reset, skipping ones already there", () => {
    const goals = byId([
      goal("sport", { week: "2026-W49", kind: "count", target: 3, done: 3, points: 30, order: 1 }),
      goal("lezen", { week: "2026-W49", done: 1, points: 10, order: 2 }),
      goal("weg", { week: "2026-W49", deletedAt: SEED_TIME }),
      goal("Lezen", { week: "2026-W50", title: "Lezen" }),
    ]);
    expect(copyGoals(goals, "2026-W50")).toEqual([{ title: "sport", kind: "count", target: 3, points: 30, order: 1 }]);
    expect(goalsOfWeek(goals, "2026-W49").map((g) => g.id)).toEqual(["sport", "lezen"]);
  });
});

describe("countdown", () => {
  const start = at("2026-12-08", "14:30");
  const min = 60_000;
  it("labels the time left", () => {
    expect(countdown(start, start - 25 * min, 120)?.label).toBe("begint over 25 min");
    expect(countdown(start, start - 80 * min, 120)?.label).toBe("begint over 1 u 20 min");
    expect(countdown(start, start - 120 * min, 120)?.label).toBe("begint over 2 uur");
    expect(countdown(start, start - 24.5 * min, 120)?.minutes).toBe(25); // rounds up
    expect(countdown(start, start - 30_000, 120)?.label).toBe("begint nu");
  });
  it("is hidden outside the window and after the start", () => {
    expect(countdown(start, start - 121 * min, 120)).toBeNull();
    expect(countdown(start, start, 120)).toBeNull();
    expect(countdown(start, start + min, 120)).toBeNull();
  });
  it("heats up and changes stage towards the start", () => {
    const far = countdown(start, start - 100 * min, 120)!;
    const near = countdown(start, start - 10 * min, 120)!;
    const now = countdown(start, start - 3 * min, 120)!;
    expect(far.stage).toBe("straks");
    expect(near.stage).toBe("bijna");
    expect(now.stage).toBe("nu");
    expect(far.heat).toBeLessThan(near.heat);
    expect(near.heat).toBeLessThan(now.heat);
  });
  it("mixes the colour from accent through warning to danger", () => {
    expect(countdownColor(120, 120)).toBe("color-mix(in oklab, var(--warning) 0%, var(--accent))");
    expect(countdownColor(15, 120)).toBe("color-mix(in oklab, var(--warning) 100%, var(--accent))");
    expect(countdownColor(0, 120)).toBe("color-mix(in oklab, var(--danger) 100%, var(--warning))");
    expect(countdownColor(7.5, 120)).toBe("color-mix(in oklab, var(--danger) 50%, var(--warning))");
  });
  it("follows the settings", () => {
    const p = { show: true, windowMin: 60, notify: true, leadMin: 10 };
    expect(countdownAt("2026-12-08", "14:30", start - 30 * min, p)?.minutes).toBe(30);
    expect(countdownAt("2026-12-08", "14:30", start - 30 * min, { ...p, show: false })).toBeNull();
    expect(countdownAt("2026-12-08", null, start - 30 * min, p)).toBeNull();
  });
  it("plans the 'zo meteen' notification leadMin before the start", () => {
    expect(soonAt(start, start - 60 * min, 10)).toBe(start - 10 * min);
    expect(soonAt(start, start - 5 * min, 10)).toBeNull(); // would be in the past
    expect(minutesLabel(90)).toBe("1 u 30 min");
  });
});

describe("note → task", () => {
  const ctx = { today: "2026-12-08", nowMin: 9 * 60, lists: [{ id: "list-werk", name: "Werk" }] };
  it("reads the first line like the quick-add bar; the rest becomes notes", () => {
    expect(noteToTask("morgen 14:00 tandarts bellen #werk !1\nvragen naar controle\nen de rekening", ctx)).toEqual({
      title: "Tandarts bellen",
      notes: "vragen naar controle\nen de rekening",
      due: "2026-12-09",
      dueTime: "14:00",
      priority: 1,
      listId: "list-werk",
      estimateMin: null,
      recurrence: null,
    });
  });
  it("keeps a plain note as title without date", () => {
    expect(noteToTask("  Oma bellen over de verjaardag  ", ctx)).toMatchObject({ title: "Oma bellen over de verjaardag", notes: "", due: null, dueTime: null });
    expect(noteToTask("   \n  ", ctx)).toBeNull();
  });
  it("shortens a long first line to its first sentence and keeps everything in the notes", () => {
    const long = `Boodschappen voor het weekend halen. ${"En verder nog heel veel andere dingen die ik moet onthouden ".repeat(3)}`.trim();
    const t = noteToTask(long, ctx)!;
    expect(t.title).toBe("Boodschappen voor het weekend halen.");
    expect(t.notes).toBe(long);
    expect(t.due).toBeNull(); // no date guessed from prose
    const words = "woord ".repeat(30).trim();
    expect(noteToTask(words, ctx)!.title).toMatch(/^woord( woord)+…$/);
  });
  it("reads note sources defensively", () => {
    expect(noteSource("voice")).toBe("voice");
    expect(noteSource("tep")).toBe("tep");
    expect(noteSource("whatever")).toBe("typed");
  });
});

describe("tidy answer (orbit-tidy)", () => {
  it("accepts a well-formed suggestion", () => {
    expect(parseTidy({ text: " Morgen om 14:00 de tandarts. ", kind: "appointment", title: "Tandarts", date: "2026-12-09", time: "14:00", endTime: "15:00" })).toEqual({
      text: "Morgen om 14:00 de tandarts.",
      kind: "appointment",
      title: "Tandarts",
      date: "2026-12-09",
      time: "14:00",
      endTime: "15:00",
    });
  });
  it("downgrades what it cannot use", () => {
    expect(parseTidy({ text: "x", kind: "appointment", title: "Overleg", date: null, time: "25:00", endTime: null })).toMatchObject({ kind: "task", time: null });
    expect(parseTidy({ text: "x", kind: "task", title: "", date: "morgen", time: null, endTime: null })).toMatchObject({ kind: "note", date: null });
    expect(parseTidy({ text: "", kind: "note" })).toBeNull();
    expect(parseTidy(null)).toBeNull();
  });
});

describe("settings for 2.2", () => {
  it("has the requested defaults", () => {
    expect(defaultSettings.goals).toEqual({ brons: 60, zilver: 80, goud: 100, minimum: 60 });
    expect(defaultSettings.countdown).toEqual({ show: true, windowMin: 120, notify: true, leadMin: 10 });
    expect(defaultSettings.notes).toEqual({ tidy: true });
  });
  it("fills them in for settings written by 2.1 and keeps unknown fields", () => {
    const s = normalizeSettings({ wake: "06:30", future: { x: 1 } } as never) as unknown as Record<string, unknown>;
    expect(s.goals).toEqual(defaultSettings.goals);
    expect(s.countdown).toEqual(defaultSettings.countdown);
    expect(s.future).toEqual({ x: 1 });
  });
  it("keeps thresholds ordered and in range", () => {
    expect(normalizeGoalPrefs({ brons: 90, zilver: 70, goud: 150, minimum: -5 })).toEqual({ brons: 90, zilver: 90, goud: 100, minimum: 0 });
    expect(normalizeGoalPrefs({ brons: 50, extra: true } as never)).toMatchObject({ brons: 50, zilver: 80, extra: true });
    expect(normalizeCountdownPrefs({ windowMin: 0, leadMin: "x" } as never)).toMatchObject({ windowMin: 1, leadMin: 10, show: true });
  });
});
