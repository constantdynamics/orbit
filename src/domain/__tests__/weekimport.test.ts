import { describe, expect, it } from "vitest";
import { CATEGORY_IDS, defaultCategories, defaultSettings, emptyCollections } from "../seed";
import type { Collections, RoutineMoment } from "../types";
import {
  decodeWeekPayload, encodeWeekPayload, planWeekImport, WEEK_ERRORS, weekdaysLabel, type WeekPayload,
} from "../weekimport";

const NOW = "2026-12-05T10:00:00.000Z";

const sample = (): WeekPayload => ({
  v: 1,
  from: "2026-12-07",
  cats: [
    { id: CATEGORY_IDS.werk, name: "Werk", color: "#8B5CF6", icon: "briefcase" },
    { id: "pauze", name: "Pauze", color: "#3A3F55", icon: "coffee", order: 9 },
  ],
  blocks: [
    { id: "werk", t: "Werk", c: CATEGORY_IDS.werk, d: [0, 1, 2, 3], s: "09:00", e: "17:00", i: "none" },
    { id: "lunch", t: "Lunch", c: "pauze", d: [0, 1, 2, 3], s: "12:30", e: "13:00", col: "#3A3F55" },
    { id: "sport", t: "Sport", c: CATEGORY_IDS.sport, d: [4], s: "18:00", e: "19:00" },
    { id: "vrij", t: "Lezen", c: null, d: [6], s: "21:00", e: "21:30", i: null, col: null },
  ],
  set: { school: "noord" },
});

/** Encode an arbitrary JSON value the same way as a real link. */
const raw = (v: unknown) => encodeWeekPayload(v as WeekPayload);
const errOf = (v: unknown) => {
  const r = decodeWeekPayload(raw(v));
  return r.ok ? null : r.error;
};

describe("week link encode/decode", () => {
  it("round trip, base64url without padding", () => {
    const p = sample();
    const s = encodeWeekPayload(p);
    expect(s).toMatch(/^[A-Za-z0-9_-]+$/);
    const r = decodeWeekPayload(s);
    expect(r).toEqual({ ok: true, payload: p });
  });
  it("unicode titles survive", () => {
    const p = sample();
    p.blocks[0].t = "Wérk ☕ 日本 🚀";
    p.cats[1].name = "Pauze 🍵";
    const r = decodeWeekPayload(encodeWeekPayload(p));
    expect(r.ok && r.payload.blocks[0].t).toBe("Wérk ☕ 日本 🚀");
    expect(r.ok && r.payload.cats[1].name).toBe("Pauze 🍵");
    // 60 emoji = 60 characters (not 120 UTF-16 units): allowed; 61 is not.
    p.blocks[0].t = "🚀".repeat(60);
    expect(decodeWeekPayload(encodeWeekPayload(p)).ok).toBe(true);
    p.blocks[0].t = "🚀".repeat(61);
    expect(errOf(p)).toBe(WEEK_ERRORS.block);
  });
  it("normalises: trims names, sorts days, uppercases colours, drops unknown keys", () => {
    const p = sample() as unknown as Record<string, unknown>;
    const blocks = p.blocks as Record<string, unknown>[];
    blocks[0] = { ...blocks[0], t: "  Werk  ", d: [3, 0, 1], extra: 1 };
    (p.cats as Record<string, unknown>[])[1].color = "#3a3f55";
    p.junk = true;
    const r = decodeWeekPayload(raw(p));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload.blocks[0]).toEqual({ id: "werk", t: "Werk", c: CATEGORY_IDS.werk, d: [0, 1, 3], s: "09:00", e: "17:00", i: "none" });
    expect(r.payload.cats[1].color).toBe("#3A3F55");
    expect("junk" in r.payload).toBe(false);
  });
  it("set without school, and school null", () => {
    expect(decodeWeekPayload(raw({ ...sample(), set: {} }))).toMatchObject({ ok: true, payload: { set: {} } });
    expect(decodeWeekPayload(raw({ ...sample(), set: { school: null } }))).toMatchObject({ ok: true, payload: { set: { school: null } } });
    const { set: _set, ...noSet } = sample();
    const r = decodeWeekPayload(raw(noSet));
    expect(r.ok && r.payload.set).toBeUndefined();
  });

  it("rejects bad transport", () => {
    expect(decodeWeekPayload("")).toEqual({ ok: false, error: WEEK_ERRORS.invalid });
    expect(decodeWeekPayload("a".repeat(16_001))).toEqual({ ok: false, error: WEEK_ERRORS.tooLong });
    expect(decodeWeekPayload("abc+/=")).toEqual({ ok: false, error: WEEK_ERRORS.invalid });
    expect(decodeWeekPayload("abcde")).toEqual({ ok: false, error: WEEK_ERRORS.invalid }); // length % 4 === 1
    expect(decodeWeekPayload(btoaUrl("not json"))).toEqual({ ok: false, error: WEEK_ERRORS.invalid });
    expect(decodeWeekPayload(bytesUrl([0xff, 0xfe, 0x7b]))).toEqual({ ok: false, error: WEEK_ERRORS.invalid }); // bad UTF-8
    expect(decodeWeekPayload(undefined as unknown as string)).toEqual({ ok: false, error: WEEK_ERRORS.invalid });
    for (const v of [null, 1, "x", []]) expect(errOf(v)).toBe(WEEK_ERRORS.invalid);
  });
  it("rejects every invalid field", () => {
    const p = sample();
    const withCat = (c: Record<string, unknown>) => ({ ...p, cats: [{ ...p.cats[1], ...c }] });
    const withBlock = (b: Record<string, unknown>) => ({ ...p, blocks: [{ ...p.blocks[1], ...b }] });
    const cases: [unknown, string][] = [
      [{ ...p, v: 2 }, WEEK_ERRORS.version],
      [{ ...p, v: "1" }, WEEK_ERRORS.version],
      [{ ...p, from: "2026-13-01" }, WEEK_ERRORS.from],
      [{ ...p, from: "2026-02-29" }, WEEK_ERRORS.from],
      [{ ...p, from: null }, WEEK_ERRORS.from],
      [{ ...p, cats: {} }, WEEK_ERRORS.invalid],
      [{ ...p, blocks: null }, WEEK_ERRORS.invalid],
      [{ ...p, cats: Array.from({ length: 21 }, (_, i) => ({ ...p.cats[1], id: `c${i}` })) }, WEEK_ERRORS.tooManyCats],
      [{ ...p, blocks: Array.from({ length: 101 }, (_, i) => ({ ...p.blocks[1], id: `b${i}` })) }, WEEK_ERRORS.tooManyBlocks],
      [withCat({ id: "Pauze" }), WEEK_ERRORS.cat],
      [withCat({ id: "x".repeat(41) }), WEEK_ERRORS.cat],
      [withCat({ name: "" }), WEEK_ERRORS.cat],
      [withCat({ name: "   " }), WEEK_ERRORS.cat],
      [withCat({ name: "x".repeat(61) }), WEEK_ERRORS.cat],
      [withCat({ color: "#FFF" }), WEEK_ERRORS.cat],
      [withCat({ color: "red" }), WEEK_ERRORS.cat],
      [withCat({ icon: "Coffee" }), WEEK_ERRORS.cat],
      [withCat({ icon: null }), WEEK_ERRORS.cat],
      [withCat({ order: "1" }), WEEK_ERRORS.cat],
      [{ ...p, cats: [p.cats[1], p.cats[1]] }, WEEK_ERRORS.duplicateCat],
      [{ ...p, cats: ["x"] }, WEEK_ERRORS.cat],
      [withBlock({ id: "a b" }), WEEK_ERRORS.block],
      [withBlock({ t: "" }), WEEK_ERRORS.block],
      [withBlock({ t: 5 }), WEEK_ERRORS.block],
      [withBlock({ c: "Bad" }), WEEK_ERRORS.block],
      [withBlock({ c: undefined }), WEEK_ERRORS.block],
      [withBlock({ col: "#12345" }), WEEK_ERRORS.block],
      [withBlock({ i: "a_b" }), WEEK_ERRORS.block],
      [withBlock({ d: [] }), WEEK_ERRORS.days],
      [withBlock({ d: [7] }), WEEK_ERRORS.days],
      [withBlock({ d: [-1] }), WEEK_ERRORS.days],
      [withBlock({ d: [1.5] }), WEEK_ERRORS.days],
      [withBlock({ d: [1, 1] }), WEEK_ERRORS.days],
      [withBlock({ d: "1" }), WEEK_ERRORS.days],
      [withBlock({ s: "24:00" }), WEEK_ERRORS.time],
      [withBlock({ e: "9:00" }), WEEK_ERRORS.time],
      [withBlock({ s: "12:60" }), WEEK_ERRORS.time],
      [withBlock({ s: "10:00", e: "10:00" }), WEEK_ERRORS.sameTime],
      [{ ...p, blocks: [p.blocks[1], p.blocks[1]] }, WEEK_ERRORS.duplicateBlock],
      [{ ...p, blocks: [1] }, WEEK_ERRORS.block],
      [{ ...p, set: { school: "oost" } }, WEEK_ERRORS.school],
      [{ ...p, set: "noord" }, WEEK_ERRORS.invalid],
    ];
    for (const [v, err] of cases) expect([JSON.stringify(v).slice(0, 80), errOf(v)]).toEqual([JSON.stringify(v).slice(0, 80), err]);
    // Boundaries that are allowed.
    expect(errOf(withBlock({ s: "23:00", e: "07:00" }))).toBeNull(); // overnight
    expect(errOf(withBlock({ s: "00:00", e: "23:59", d: [0, 1, 2, 3, 4, 5, 6] }))).toBeNull();
    expect(errOf(withCat({ name: "x".repeat(60), id: "x".repeat(40) }))).toBeNull();
    expect(errOf(withBlock({ c: "bestaande-cat" }))).toBeNull(); // resolved later, in plan
  });
});

function btoaUrl(s: string) {
  return bytesUrl([...new TextEncoder().encode(s)]);
}
function bytesUrl(bytes: number[]) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

describe("planWeekImport", () => {
  const db = (): Pick<Collections, "categories" | "moments"> => {
    const c = emptyCollections();
    return { categories: c.categories, moments: c.moments };
  };

  it("creates moments with deterministic ids and the agreed fields", () => {
    const plan = planWeekImport(db(), sample(), NOW, defaultSettings);
    expect(plan.moments.map((m) => m.id)).toEqual(["wk-werk", "wk-lunch", "wk-sport", "wk-vrij"]);
    expect(plan.skipped).toEqual([]);
    const werk = plan.moments[0];
    expect(werk).toEqual<RoutineMoment>({
      id: "wk-werk", createdAt: NOW, updatedAt: NOW, deletedAt: null,
      kind: "routine", title: "Werk", categoryId: CATEGORY_IDS.werk, icon: "none", color: null,
      start: "09:00", end: "17:00", allDay: false, notes: "", prep: [], remindAtStart: false,
      weekdays: [0, 1, 2, 3], from: "2026-12-07", until: null,
    });
    const lunch = plan.moments[1];
    expect(lunch).toMatchObject({ categoryId: "wk-cat-pauze", color: "#3A3F55", icon: null });
    expect(plan.moments[2]).toMatchObject({ categoryId: CATEGORY_IDS.sport, icon: null, color: null });
    expect(plan.moments[3]).toMatchObject({ categoryId: null, weekdays: [6] });
  });

  it("reuses a seeded category (update keeps other fields) and creates a new one", () => {
    const d = db();
    const plan = planWeekImport(d, sample(), NOW, defaultSettings);
    const werk = plan.categories.find((c) => c.id === CATEGORY_IDS.werk)!;
    expect(werk).toEqual({ ...d.categories[CATEGORY_IDS.werk], color: "#8B5CF6", updatedAt: NOW });
    const pauze = plan.categories.find((c) => c.id === "wk-cat-pauze")!;
    expect(pauze).toEqual({ id: "wk-cat-pauze", createdAt: NOW, updatedAt: NOW, deletedAt: null, name: "Pauze", color: "#3A3F55", icon: "coffee", order: 9 });
    expect(plan.categories).toHaveLength(2); // Sport is referenced by id only, not in cats: untouched
    expect(plan.summary.newCats).toEqual(["Pauze"]);
    expect(plan.summary.changedCats).toEqual(["Werk"]);
  });

  it("never renames an existing category: only its colour follows the link", () => {
    const d = db();
    d.categories[CATEGORY_IDS.werk] = { ...d.categories[CATEGORY_IDS.werk], name: "Kantoor" };
    const p = sample();
    p.cats[0] = { ...p.cats[0], name: "Sportschool" };
    const plan = planWeekImport(d, p, NOW, defaultSettings);
    const werk = plan.categories.find((c) => c.id === CATEGORY_IDS.werk)!;
    expect(werk).toMatchObject({ name: "Kantoor", color: "#8B5CF6" });
    expect(plan.summary.changedCats).toEqual(["Kantoor"]);
    // Same colour, other name: nothing to put.
    p.cats[0].color = d.categories[CATEGORY_IDS.werk].color.toUpperCase();
    const same = planWeekImport(d, p, NOW, defaultSettings);
    expect(same.categories.map((c) => c.id)).toEqual(["wk-cat-pauze"]);
    expect(same.summary.changedCats).toEqual([]);
  });

  it("unchanged existing category is not put; new category without order gets the next order", () => {
    const p = sample();
    p.cats[0].color = defaultCategories()[CATEGORY_IDS.werk].color;
    delete p.cats[1].order;
    const plan = planWeekImport(db(), p, NOW, defaultSettings);
    expect(plan.categories.map((c) => `${c.id} ${c.order}`)).toEqual(["wk-cat-pauze 6"]);
    expect(plan.summary.changedCats).toEqual([]);
  });

  it("a payload category whose id is unknown in db gets the wk-cat- prefix; unused cats are not created", () => {
    const p = sample();
    p.cats.push({ id: "ongebruikt", name: "Ongebruikt", color: "#112233", icon: "tag" });
    const plan = planWeekImport(db(), p, NOW, defaultSettings);
    expect(plan.categories.map((c) => c.id).sort()).toEqual([CATEGORY_IDS.werk, "wk-cat-pauze"]);
  });

  it("unknown category reference is skipped", () => {
    const p = sample();
    p.blocks[2].c = "bestaat-niet";
    const plan = planWeekImport(db(), p, NOW, defaultSettings);
    expect(plan.skipped).toEqual([{ id: "wk-sport", title: "Sport", reason: "onbekende categorie" }]);
    expect(plan.moments.map((m) => m.id)).not.toContain("wk-sport");
  });

  it("is idempotent: applying twice skips everything", () => {
    const d = db();
    const first = planWeekImport(d, sample(), NOW, defaultSettings);
    for (const c of first.categories) d.categories[c.id] = c;
    for (const m of first.moments) d.moments[m.id] = m;
    const settings = { freeDays: { ...defaultSettings.freeDays, ...first.settingsPatch!.freeDays! } };
    const again = planWeekImport(d, sample(), "2026-12-06T10:00:00.000Z", settings);
    expect(again.moments).toEqual([]);
    expect(again.categories).toEqual([]);
    expect(again.skipped.map((s) => `${s.id} ${s.reason}`)).toEqual([
      "wk-werk bestaat al", "wk-lunch bestaat al", "wk-sport bestaat al", "wk-vrij bestaat al",
    ]);
    expect(again.settingsPatch).toBeNull();
    expect(again.summary).toEqual({ perDay: { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] }, newCats: [], changedCats: [] });
  });

  it("a deleted moment with the same id is not silently resurrected: it is reported as deleted earlier", () => {
    const d = db();
    const first = planWeekImport(d, sample(), NOW, defaultSettings);
    d.moments["wk-lunch"] = { ...first.moments[1], deletedAt: NOW };
    const plan = planWeekImport(d, sample(), NOW, defaultSettings);
    expect(plan.skipped).toEqual([{ id: "wk-lunch", title: "Lunch", reason: "eerder verwijderd" }]);
    expect(plan.categories.map((c) => c.id)).toEqual([CATEGORY_IDS.werk]); // Pauze only used by the skipped block
  });

  it("after Undo (every block a tombstone) the user can add the week again: revive keeps the ids", () => {
    const d = db();
    const first = planWeekImport(d, sample(), NOW, defaultSettings);
    for (const c of first.categories) d.categories[c.id] = { ...c, deletedAt: NOW };
    for (const m of first.moments) d.moments[m.id] = { ...m, deletedAt: NOW };
    const later = "2026-12-06T10:00:00.000Z";
    const plan = planWeekImport(d, sample(), later, defaultSettings);
    expect(plan.moments).toEqual([]);
    expect(plan.skipped.every((s) => s.reason === "eerder verwijderd")).toBe(true);
    const again = planWeekImport(d, sample(), later, defaultSettings, { revive: true });
    expect(again.moments.map((m) => m.id)).toEqual(first.moments.map((m) => m.id));
    expect(again.moments.every((m) => m.deletedAt === null && m.updatedAt === later && m.createdAt === NOW)).toBe(true);
    expect(again.skipped).toEqual([]);
    expect(again.categories.map((c) => c.id)).toContain("wk-cat-pauze"); // the deleted imported category comes back too
  });

  it("valid from today: a link opened after its from date starts today (as the preview says)", () => {
    const p = sample();
    const late = planWeekImport(db(), { ...p, from: "2026-12-01" }, NOW, defaultSettings, { today: "2026-12-07" });
    expect(late.moments.every((m) => m.from === "2026-12-07")).toBe(true);
    const ahead = planWeekImport(db(), { ...p, from: "2027-01-04" }, NOW, defaultSettings, { today: "2026-12-07" });
    expect(ahead.moments.every((m) => m.from === "2027-01-04")).toBe(true);
    expect(planWeekImport(db(), { ...p, from: "2026-12-01" }, NOW, defaultSettings).moments[0].from).toBe("2026-12-01");
  });

  it("summary per day, sorted by start", () => {
    const plan = planWeekImport(db(), sample(), NOW, defaultSettings);
    expect(plan.summary.perDay[0]).toEqual(["09:00–17:00 Werk", "12:30–13:00 Lunch"]);
    expect(plan.summary.perDay[4]).toEqual(["18:00–19:00 Sport"]);
    expect(plan.summary.perDay[5]).toEqual([]);
    expect(plan.summary.perDay[6]).toEqual(["21:00–21:30 Lezen"]);
    expect(weekdaysLabel([3, 0, 1])).toBe("ma, di, do");
  });

  it("settingsPatch only when set.school is given and differs", () => {
    const withPeriods = {
      freeDays: { holidays: false, school: null, periods: [{ id: "p", title: "Weg", from: "2027-01-01", to: "2027-01-02" }] },
    };
    expect(planWeekImport(db(), sample(), NOW, withPeriods).settingsPatch).toEqual({
      freeDays: { holidays: false, school: "noord", periods: withPeriods.freeDays.periods },
    });
    const { set: _s, ...noSet } = sample();
    expect(planWeekImport(db(), noSet, NOW, defaultSettings).settingsPatch).toBeNull();
    expect(planWeekImport(db(), { ...sample(), set: {} }, NOW, defaultSettings).settingsPatch).toBeNull();
    const noord = { freeDays: { ...defaultSettings.freeDays, school: "noord" as const } };
    expect(planWeekImport(db(), { ...sample(), set: { school: null } }, NOW, noord).settingsPatch).toEqual({
      freeDays: { holidays: true, school: null, periods: [] },
    });
    expect(planWeekImport(db(), sample(), NOW).settingsPatch).toEqual({ freeDays: { holidays: true, school: "noord", periods: [] } });
  });
});
