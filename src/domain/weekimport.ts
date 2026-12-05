// Vaste week via a one-time link: `#/week?d=<payload>`. The payload is a compact,
// versioned JSON document (base64url, UTF-8) that adds a fixed week of routine
// moments plus the categories they use. Decoding validates strictly and never
// throws; planning is pure and uses deterministic ids, so opening the same link
// twice (or on two devices) never duplicates anything.
import { DAY_SHORT } from "./dates";
import { isValidDateKey, normalizeFreeDayPrefs, SCHOOL_REGIONS } from "./freedays";
import type {
  Category, Collections, DateKey, DocMeta, HHMM, ID, ISODateTime, RoutineMoment, SchoolRegion, Settings, Weekday,
} from "./types";

export type WeekPayloadCategory = { id: string; name: string; color: string; icon: string; order?: number };
export type WeekPayloadBlock = {
  id: string;
  /** Title. */
  t: string;
  /** Category id: one from `cats` or an existing category id; null = none. */
  c: string | null;
  /** Weekdays, 0 = maandag … 6 = zondag (the domain Weekday type). */
  d: Weekday[];
  /** Start / end, "HH:MM"; e < s means it ends the next day. */
  s: HHMM;
  e: HHMM;
  /** Fixed colour override (#RRGGBB); null/absent = category colour. */
  col?: string | null;
  /** Icon name, "none" = Geen icoon; null/absent = category icon. */
  i?: string | null;
};
export type WeekPayload = {
  v: 1;
  /** Valid from (inclusive); no end date. */
  from: DateKey;
  cats: WeekPayloadCategory[];
  blocks: WeekPayloadBlock[];
  set?: { school?: SchoolRegion | null };
};

export type DecodeResult = { ok: true; payload: WeekPayload } | { ok: false; error: string };

export const WEEK_LINK_MAX_LENGTH = 16_000;
export const WEEK_MAX_CATS = 20;
export const WEEK_MAX_BLOCKS = 100;
const MAX_NAME = 60;

const ID_RE = /^[a-z0-9-]{1,40}$/;
const ICON_RE = /^[a-z0-9-]{1,40}$/;
const COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const B64URL_RE = /^[A-Za-z0-9_-]*$/;

/** Dutch error texts (short; shown in the import sheet). */
export const WEEK_ERRORS = {
  tooLong: "Link is te lang",
  invalid: "Link is ongeldig",
  version: "Onbekende versie van de link",
  from: "Ongeldige startdatum",
  tooManyCats: "Te veel categorieën",
  tooManyBlocks: "Te veel blokken",
  cat: "Ongeldige categorie",
  duplicateCat: "Dubbele categorie",
  block: "Ongeldig blok",
  duplicateBlock: "Dubbel blok",
  days: "Ongeldige dagen",
  time: "Ongeldige tijd",
  sameTime: "Begin en eind zijn gelijk",
  school: "Ongeldige regio",
} as const;

// ---- base64url ---------------------------------------------------------------

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** base64url (no padding) of the UTF-8 JSON. Does not validate: use decode to check. */
export function encodeWeekPayload(p: WeekPayload): string {
  return toBase64Url(new TextEncoder().encode(JSON.stringify(p)));
}

// ---- decode + validate ---------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const charLen = (s: string) => Array.from(s).length;

function cleanName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  const n = charLen(t);
  return n >= 1 && n <= MAX_NAME ? t : null;
}

const isIcon = (v: unknown): v is string => typeof v === "string" && (v === "none" || ICON_RE.test(v));

class Invalid extends Error {}
const fail = (msg: string): never => {
  throw new Invalid(msg);
};

function parseCat(raw: unknown): WeekPayloadCategory {
  if (!isObj(raw)) return fail(WEEK_ERRORS.cat);
  const { id, color, icon, order } = raw;
  const name = cleanName(raw.name);
  if (typeof id !== "string" || !ID_RE.test(id) || name === null) return fail(WEEK_ERRORS.cat);
  if (typeof color !== "string" || !COLOR_RE.test(color) || !isIcon(icon)) return fail(WEEK_ERRORS.cat);
  if (order !== undefined && (typeof order !== "number" || !Number.isFinite(order))) return fail(WEEK_ERRORS.cat);
  const cat: WeekPayloadCategory = { id, name, color: color.toUpperCase(), icon };
  if (order !== undefined) cat.order = order;
  return cat;
}

function parseBlock(raw: unknown): WeekPayloadBlock {
  if (!isObj(raw)) return fail(WEEK_ERRORS.block);
  const { id, c, d, s, e, col, i } = raw;
  const t = cleanName(raw.t);
  if (typeof id !== "string" || !ID_RE.test(id) || t === null) return fail(WEEK_ERRORS.block);
  if (c !== null && (typeof c !== "string" || !ID_RE.test(c))) return fail(WEEK_ERRORS.block);
  if (!Array.isArray(d) || d.length < 1 || d.length > 7) return fail(WEEK_ERRORS.days);
  if (!d.every((x) => Number.isInteger(x) && x >= 0 && x <= 6) || new Set(d).size !== d.length) return fail(WEEK_ERRORS.days);
  if (typeof s !== "string" || typeof e !== "string" || !HHMM_RE.test(s) || !HHMM_RE.test(e)) return fail(WEEK_ERRORS.time);
  if (s === e) return fail(WEEK_ERRORS.sameTime);
  if (col !== undefined && col !== null && (typeof col !== "string" || !COLOR_RE.test(col))) return fail(WEEK_ERRORS.block);
  if (i !== undefined && i !== null && !isIcon(i)) return fail(WEEK_ERRORS.block);
  const block: WeekPayloadBlock = { id, t, c: c as string | null, d: [...(d as Weekday[])].sort((a, b) => a - b), s, e };
  if (col !== undefined) block.col = col === null ? null : (col as string).toUpperCase();
  if (i !== undefined) block.i = i as string | null;
  return block;
}

function parsePayload(raw: unknown): WeekPayload {
  if (!isObj(raw)) return fail(WEEK_ERRORS.invalid);
  if (raw.v !== 1) return fail(WEEK_ERRORS.version);
  if (!isValidDateKey(raw.from)) return fail(WEEK_ERRORS.from);
  if (!Array.isArray(raw.cats) || !Array.isArray(raw.blocks)) return fail(WEEK_ERRORS.invalid);
  if (raw.cats.length > WEEK_MAX_CATS) return fail(WEEK_ERRORS.tooManyCats);
  if (raw.blocks.length > WEEK_MAX_BLOCKS) return fail(WEEK_ERRORS.tooManyBlocks);
  const cats = raw.cats.map(parseCat);
  if (new Set(cats.map((x) => x.id)).size !== cats.length) return fail(WEEK_ERRORS.duplicateCat);
  const blocks = raw.blocks.map(parseBlock);
  if (new Set(blocks.map((x) => x.id)).size !== blocks.length) return fail(WEEK_ERRORS.duplicateBlock);
  const payload: WeekPayload = { v: 1, from: raw.from, cats, blocks };
  if (raw.set !== undefined) {
    if (!isObj(raw.set)) return fail(WEEK_ERRORS.invalid);
    const school = raw.set.school;
    if (school === undefined) payload.set = {};
    else if (school === null || (typeof school === "string" && (SCHOOL_REGIONS as readonly string[]).includes(school))) {
      payload.set = { school: school as SchoolRegion | null };
    } else return fail(WEEK_ERRORS.school);
  }
  return payload;
}

/** Decode + strictly validate a link payload. Never throws. */
export function decodeWeekPayload(str: string): DecodeResult {
  try {
    if (typeof str !== "string" || str.length === 0) return { ok: false, error: WEEK_ERRORS.invalid };
    if (str.length > WEEK_LINK_MAX_LENGTH) return { ok: false, error: WEEK_ERRORS.tooLong };
    if (!B64URL_RE.test(str) || str.length % 4 === 1) return { ok: false, error: WEEK_ERRORS.invalid };
    let json: unknown;
    try {
      json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(fromBase64Url(str)));
    } catch {
      return { ok: false, error: WEEK_ERRORS.invalid };
    }
    return { ok: true, payload: parsePayload(json) };
  } catch (err) {
    return { ok: false, error: err instanceof Invalid ? err.message : WEEK_ERRORS.invalid };
  }
}

// ---- plan ------------------------------------------------------------------------

export type WeekImportSkip = { id: ID; title: string; reason: "bestaat al" | "eerder verwijderd" | "onbekende categorie" };
export type WeekImportPlan = {
  /** Categories to put: new ones, or existing ones whose colour changed (name and other fields kept). */
  categories: Category[];
  /** New routine moments to put. */
  moments: RoutineMoment[];
  skipped: WeekImportSkip[];
  /** Settings to patch (school holidays), or null when nothing changes. */
  settingsPatch: Partial<Settings> | null;
  summary: {
    /** Per weekday: "09:00–17:00 Werk" for each new moment, sorted by start. */
    perDay: Record<Weekday, string[]>;
    newCats: string[];
    changedCats: string[];
  };
};

/** Moment id for a payload block. */
export const weekMomentId = (blockId: string): ID => `wk-${blockId}`;
/** Category id for a payload category that does not exist yet. */
export const weekCategoryId = (catId: string): ID => `wk-cat-${catId}`;

const stamp = (id: ID, nowIso: ISODateTime): DocMeta => ({ id, createdAt: nowIso, updatedAt: nowIso, deletedAt: null });

/**
 * What adding the week would change. Pure: the caller puts the returned docs and
 * applies settingsPatch. Moments whose id already exists are skipped ("bestaat
 * al"); deleted ones too ("eerder verwijderd"), unless `revive`: the user asked
 * to add them again (same id, a newer stamp, so every device converges).
 * Categories are only created/updated when a new moment uses them.
 * `today` (local DateKey): the week is valid from today (DECISIONS 22), so a
 * link opened after its `from` date starts today, as the preview says.
 */
export function planWeekImport(
  db: Pick<Collections, "categories" | "moments">,
  payload: WeekPayload,
  nowIso: ISODateTime,
  current?: Pick<Settings, "freeDays">,
  opts: { revive?: boolean; today?: DateKey } = {},
): WeekImportPlan {
  const from = opts.today && opts.today > payload.from ? opts.today : payload.from;
  // Payload category id → target doc id. An existing live category keeps its id
  // (so a payload can reuse the seeded CATEGORY_IDS); otherwise "wk-cat-<id>".
  const catTarget = new Map<string, ID>();
  for (const c of payload.cats) {
    const existing = db.categories[c.id];
    catTarget.set(c.id, existing && !existing.deletedAt ? c.id : weekCategoryId(c.id));
  }
  const resolveCat = (c: string | null): ID | null | undefined => {
    if (c === null) return null;
    const t = catTarget.get(c);
    if (t) return t;
    const existing = db.categories[c];
    return existing && !existing.deletedAt ? c : undefined;
  };

  const moments: RoutineMoment[] = [];
  const skipped: WeekImportSkip[] = [];
  const usedCats = new Set<ID>();
  for (const b of payload.blocks) {
    const id = weekMomentId(b.id);
    const prev = db.moments[id];
    if (prev && !prev.deletedAt) {
      skipped.push({ id, title: b.t, reason: "bestaat al" });
      continue;
    }
    if (prev && !opts.revive) {
      skipped.push({ id, title: b.t, reason: "eerder verwijderd" });
      continue;
    }
    const categoryId = resolveCat(b.c);
    if (categoryId === undefined) {
      skipped.push({ id, title: b.t, reason: "onbekende categorie" });
      continue;
    }
    if (categoryId) usedCats.add(categoryId);
    moments.push({
      ...stamp(id, nowIso),
      ...(prev?.createdAt ? { createdAt: prev.createdAt } : {}),
      kind: "routine",
      title: b.t,
      categoryId,
      icon: b.i ?? null,
      color: b.col ?? null,
      start: b.s,
      end: b.e,
      allDay: false,
      notes: "",
      prep: [],
      remindAtStart: false,
      weekdays: [...b.d],
      from,
      until: null,
    });
  }

  const categories: Category[] = [];
  const newCats: string[] = [];
  const changedCats: string[] = [];
  let nextOrder = Math.max(0, ...Object.values(db.categories).map((c) => c.order)) + 1;
  for (const c of payload.cats) {
    const id = catTarget.get(c.id)!;
    if (!usedCats.has(id)) continue;
    const existing = db.categories[id];
    if (existing && !existing.deletedAt) {
      // An existing category keeps the user's name: a link only sets its colour ("Nieuwe kleur voor Werk").
      if (existing.color.toUpperCase() === c.color) continue;
      categories.push({ ...existing, color: c.color, updatedAt: nowIso });
      changedCats.push(existing.name);
    } else {
      // New, or a deleted earlier import that a new moment needs again (revived).
      categories.push({
        ...stamp(id, nowIso),
        ...(existing ? { createdAt: existing.createdAt } : {}),
        name: c.name,
        color: c.color,
        icon: c.icon,
        order: c.order ?? nextOrder++,
      });
      newCats.push(c.name);
    }
  }

  const perDay = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] } as Record<Weekday, string[]>;
  const sorted = [...moments].sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title, "nl"));
  for (const m of sorted) for (const d of m.weekdays) perDay[d].push(`${m.start}–${m.end} ${m.title}`);

  let settingsPatch: Partial<Settings> | null = null;
  const school = payload.set?.school;
  if (school !== undefined) {
    const fd = normalizeFreeDayPrefs(current?.freeDays);
    if (fd.school !== school) settingsPatch = { freeDays: { ...fd, school } };
  }

  return { categories, moments, skipped, settingsPatch, summary: { perDay, newCats, changedCats } };
}

/** "ma, di, wo" for a block's weekdays (preview helper). */
export function weekdaysLabel(days: readonly Weekday[]): string {
  return [...days].sort((a, b) => a - b).map((d) => DAY_SHORT[d]).join(", ");
}
