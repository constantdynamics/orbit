// Pure day model for Vandaag: the "Je dag" timeline rows and the round day clock
// (SPEC-PLANETARIUM §6a, UI-MAP §4.1). No React, no store, no closures: the
// components map `ref` to handlers. Relative imports only (vitest has no "@/" alias).
import { prepEntries, prepProgress } from "../../domain/agenda";
import { dateKey, durationLabel, fromMin, hhmmOf, minutesOfDay, toMin } from "../../domain/dates";
import { CATEGORY_COLORS } from "../../domain/palette";
import { isOpen } from "../../domain/tasks";
import type { DayPlan, Occurrence, Settings, Task, TaskList } from "../../domain/types";
import { ang, arc, blockArc, clampMin, DAY_DIAL, midAngle, pt, type DialRange } from "../kit/orbit";

export type DayItemKind = "moment" | "plan" | "break" | "task" | "prep" | "sleep";

export type DayItem = {
  /** "occ:<occKey>" | "prep:<occKey>:<stepId>" | "plan:<id>" | "task:<id>" | "sleep" */
  key: string;
  kind: DayItemKind;
  /** Minutes since local midnight of `today` (> 1440 = after midnight). */
  startMin: number;
  /** null = an instant (prep step, timed task, bedtime). */
  endMin: number | null;
  time: string;
  title: string;
  meta: string;
  /** null = "Geen icoon" (an agenda block without icon): the timeline draws a planet dot. */
  icon: string | null;
  /** Hex (occurrence / category colour) or null = accent. */
  color: string | null;
  routine?: boolean;
  changed?: boolean;
  done: boolean;
  past: boolean;
  current: boolean;
  /** Starts inside an agenda block (drawn indented under it in the timeline). */
  nested: boolean;
  /** Accessible name of the row's checkbox; null = the row has no checkbox. */
  checkLabel: string | null;
  ref: { occKey?: string; taskId?: string; stepId?: string; planItemId?: string };
};

export type DayInput = {
  nowMs: number;
  today: string;
  occ2: Occurrence[];
  occToday: Occurrence[];
  plan: DayPlan | null;
  tasks: Record<string, Task>;
  lists: Record<string, TaskList>;
  settings: Pick<Settings, "wake" | "sleep" | "winddown">;
};

/**
 * Wall-clock minutes of the day (what the clock shows). NOT (ms − local midnight) / 60 000: on the two DST days
 * that is an hour off after 02:00/03:00, while block starts (toMin) are wall-clock minutes.
 */
export const minOfDay = (ms: number): number => minutesOfDay(new Date(ms));

/** "45 min vrij" — the free time until the next commitment (Wat nu? context). */
export function freeLabel(min: number | null): string {
  if (min === null) return "Rest van de dag vrij";
  if (min < 1) return "Nu bezet";
  return `${durationLabel(min)} vrij`;
}

/** Everything on today's timeline, sorted by start (agenda blocks first on a tie). */
export function buildDayItems(i: DayInput): DayItem[] {
  const { nowMs, today, tasks, lists, settings } = i;
  const nowMin = minOfDay(nowMs);
  const livePlan = i.plan && i.plan.status !== "dismissed" ? i.plan : null;
  const liveList = (id: string | null | undefined) => {
    const l = id ? lists[id] : undefined;
    return l && !l.deletedAt ? l : undefined;
  };
  const out: DayItem[] = [];

  for (const o of i.occToday) {
    if (o.allDay) continue;
    const p = prepProgress(o);
    const s = toMin(o.start);
    const e = toMin(o.end) <= s ? toMin(o.end) + 1440 : toMin(o.end); // as agenda.ts: an end at or before the start is the next day
    out.push({
      key: `occ:${o.key}`,
      kind: "moment",
      startMin: s,
      endMin: Math.max(s, Math.min(1440, e)),
      time: `${o.start}–${o.end}`,
      title: o.title,
      meta: [o.kind === "routine" ? "Vast" : "Afspraak", p.total ? `voorbereiding ${p.done}/${p.total}` : null, o.changed ? "aangepast" : null].filter(Boolean).join(" · "),
      icon: o.icon,
      color: o.color,
      routine: o.kind === "routine",
      changed: o.changed,
      done: false,
      past: o.endMs <= nowMs,
      current: o.startMs <= nowMs && nowMs < o.endMs,
      nested: false,
      checkLabel: null,
      ref: { occKey: o.key },
    });
  }

  // Preparation steps that fall today (also for tomorrow's blocks).
  for (const o of i.occ2) {
    for (const e of prepEntries(o)) {
      if (dateKey(new Date(e.atMs)) !== today) continue;
      out.push({
        key: `prep:${o.key}:${e.step.id}`,
        kind: "prep",
        startMin: minOfDay(e.atMs),
        endMin: null,
        time: hhmmOf(e.atMs),
        title: e.step.title,
        meta: `Voorbereiding ${o.title.toLocaleLowerCase("nl")}`,
        icon: e.step.remind ? "bell-ringing" : "list-checks",
        color: o.color,
        done: e.done,
        past: e.atMs < nowMs - 30 * 60_000,
        current: false,
        nested: false,
        checkLabel: `${e.step.title}: ${e.done ? "niet gedaan" : "gedaan"}`,
        ref: { occKey: o.key, stepId: e.step.id },
      });
    }
  }

  const planned = new Set<string>();
  if (livePlan) {
    for (const it of livePlan.items) {
      const s = toMin(it.start);
      const e = s + it.durationMin;
      const task = it.taskId ? tasks[it.taskId] : undefined;
      if (it.taskId) planned.add(it.taskId);
      const list = liveList(task?.listId);
      const isBreak = it.kind === "break";
      const live = task && !task.deletedAt ? task : undefined;
      out.push({
        key: `plan:${it.id}`,
        kind: isBreak ? "break" : "plan",
        startMin: s,
        endMin: e,
        time: `${it.start}–${fromMin(e)}`,
        title: it.title,
        meta: isBreak ? "Pauze" : it.kind === "focus" ? "Focus" : ["Taak", list?.name].filter(Boolean).join(" · "),
        icon: isBreak ? "coffee" : list ? list.icon : it.kind === "focus" ? "target" : "note",
        color: isBreak ? null : (list?.color ?? null),
        done: !!task?.doneAt,
        past: e <= nowMin,
        current: s <= nowMin && nowMin < e,
        nested: false,
        checkLabel: live ? `${live.title}: ${live.doneAt ? "terugzetten" : "afvinken"}` : null,
        ref: { planItemId: it.id, taskId: task?.id },
      });
    }
  }

  for (const t of Object.values(tasks)) {
    if (!t.dueTime || t.due !== today || t.deletedAt || planned.has(t.id)) continue;
    if (!isOpen(t) && !(t.doneAt && dateKey(new Date(t.doneAt)) === today)) continue;
    const list = liveList(t.listId);
    const s = toMin(t.dueTime);
    out.push({
      key: `task:${t.id}`,
      kind: "task",
      startMin: s,
      endMin: null,
      time: t.dueTime,
      title: t.title,
      meta: ["Taak", list?.name, t.estimateMin ? `${t.estimateMin} min` : null].filter(Boolean).join(" · "),
      icon: list ? list.icon : "note",
      color: list?.color ?? null,
      done: !!t.doneAt,
      past: s < nowMin - 30,
      current: false,
      nested: false,
      checkLabel: `${t.title}: ${t.doneAt ? "terugzetten" : "afvinken"}`,
      ref: { taskId: t.id },
    });
  }

  if (settings.winddown.enabled) {
    const s = toMin(settings.sleep);
    out.push({
      key: "sleep",
      kind: "sleep",
      startMin: s < toMin(settings.wake) ? s + 1440 : s,
      endMin: null,
      time: settings.sleep,
      title: "Naar bed",
      meta: `Slaapplanner · wekker ${settings.wake}`,
      icon: "bed",
      color: CATEGORY_COLORS.slaap,
      done: false,
      past: false,
      current: false,
      nested: false,
      checkLabel: null,
      ref: {},
    });
  }

  out.sort((a, b) => a.startMin - b.startMin || (a.kind === "moment" ? -1 : 0) - (b.kind === "moment" ? -1 : 0));

  // A task or step that starts inside an agenda block is drawn indented under it.
  const blocks = out.filter((x) => x.kind === "moment");
  for (const x of out) {
    if (x.kind === "moment" || x.kind === "sleep") continue;
    x.nested = blocks.some((b) => b.startMin <= x.startMin && x.startMin < (b.endMin ?? b.startMin));
  }
  return out;
}

/** The item a "Wat nu?" step points at (timeline node ring, dial dot ring), if it is on today's timeline. */
export function nextItemKey(items: DayItem[], step: { id: string; taskId: string | null; occurrenceKey: string | null; stepId: string | null } | null): string | null {
  if (!step) return null;
  const byKey = items.find((x) => x.key === step.id);
  if (byKey) return byKey.key;
  if (step.taskId) {
    const t = items.find((x) => x.ref.taskId === step.taskId && (x.kind === "task" || x.kind === "plan"));
    if (t) return t.key;
  }
  if (step.occurrenceKey && !step.stepId) {
    const o = items.find((x) => x.kind === "moment" && x.ref.occKey === step.occurrenceKey);
    if (o) return o.key;
  }
  return null;
}

// ---- Day clock model ----------------------------------------------------------

export type DialArc = { key: string; from: number; to: number; color: string; title: string };
export type DialDot = { key: string; at: number; tone: "accent" | "accent2"; title: string; next?: boolean; done?: boolean };
export type DialModel = { arcs: DialArc[]; dots: DialDot[]; from: number; to: number };

type Seg = DialArc;

/**
 * Arcs (agenda blocks + the sleep window, flattened, clamped to the range) and dots
 * (timed / planned tasks in accent, prep steps in accent 2). Flattening: a one-off wins
 * over a routine block, which is split around it; among equals the later start wins;
 * the sleep window loses to everything.
 */
export function dialModel(items: DayItem[], o: { sleep: string; wake?: string; nextKey?: string | null; from?: number; to?: number }): DialModel {
  const from = o.from ?? DAY_DIAL.from;
  const to = o.to ?? DAY_DIAL.to;
  type Block = Seg & { rank: number; start: number };
  const blocks: Block[] = [];
  const sleepMin = toMin(o.sleep);
  const wakeMin = o.wake ? toMin(o.wake) : 0;
  if (sleepMin > wakeMin && sleepMin < to) {
    blocks.push({ key: "sleep", from: sleepMin, to, color: CATEGORY_COLORS.slaap, title: "Naar bed", rank: 0, start: sleepMin });
  }
  for (const x of items) {
    if (x.kind !== "moment" || x.endMin === null) continue;
    blocks.push({ key: x.key, from: x.startMin, to: x.endMin, color: x.color ?? CATEGORY_COLORS.werk, title: x.title, rank: x.routine ? 1 : 2, start: x.startMin });
  }
  blocks.sort((a, b) => a.rank - b.rank || a.start - b.start);

  let segs: Seg[] = [];
  for (const b of blocks) {
    const s = Math.max(from, b.from);
    const e = Math.min(to, b.to);
    if (e <= s) continue;
    const next: Seg[] = [];
    for (const g of segs) {
      if (g.to <= s || g.from >= e) {
        next.push(g);
        continue;
      }
      if (g.from < s) next.push({ ...g, to: s });
      if (g.to > e) next.push({ ...g, from: e });
    }
    next.push({ key: b.key, from: s, to: e, color: b.color, title: b.title });
    segs = next;
  }
  segs.sort((a, b) => a.from - b.from);
  // Pieces of one split block keep a unique key.
  const seen = new Map<string, number>();
  const arcs = segs.map((g) => {
    const n = seen.get(g.key) ?? 0;
    seen.set(g.key, n + 1);
    return n ? { ...g, key: `${g.key}#${n}` } : g;
  });

  const dots: DialDot[] = [];
  for (const x of items) {
    if (x.kind !== "task" && x.kind !== "plan" && x.kind !== "prep") continue;
    if (x.startMin < from || x.startMin > to) continue;
    dots.push({
      key: x.key,
      at: x.startMin,
      tone: x.kind === "prep" ? "accent2" : "accent",
      title: x.title,
      next: o.nextKey ? x.key === o.nextKey : undefined,
      done: x.done || undefined,
    });
  }
  return { arcs, dots, from, to };
}

const hm = (min: number) => (min >= 1440 ? "24:00" : fromMin(min));

/** Dutch accessible name for the dial (role="img"); the timeline is the tappable equivalent. */
export function dialLabel(model: DialModel, nowMin: number, freeText: string | null): string {
  const parts: string[] = [];
  for (const a of model.arcs) parts.push(a.key === "sleep" ? `naar bed ${hm(a.from)}` : `${a.title} ${hm(a.from)} tot ${hm(a.to)}`);
  for (const d of model.dots) parts.push(`${d.tone === "accent2" ? "voorbereiding" : "taak"} ${d.title} om ${hm(d.at)}${d.next ? " (suggestie)" : ""}`);
  const head = `Dagwijzer van ${hm(model.from)} tot ${hm(model.to)}: ${parts.length ? parts.join(", ") : "nog niets gepland"}.`;
  return `${head} Nu is het ${hm(nowMin)}${freeText ? `, ${freeText.toLocaleLowerCase("nl")}` : ""}.`;
}

// ---- Day clock geometry ---------------------------------------------------------

export type DialSize = "phone" | "laptop";

/** SPEC §6a sizes table (phone Vandaag, laptop Vandaag / companion column). */
export const DIAL_SIZES = {
  phone: { box: 272, c: 136, r: 118, stroke: 14, inset: 4.2, labelR: 88, orbitR: 74, dotR: 102, dot: 4, nextDot: 5, nextRing: 9, sat: 6.5, satRing: 11, core: 2.2 },
  laptop: { box: 184, c: 92, r: 80, stroke: 11, inset: 4.5, labelR: 0, orbitR: 0, dotR: 66, dot: 3.5, nextDot: 3.5, nextRing: 6.5, sat: 5.5, satRing: 9, core: 1.8 },
} as const;

export type DialGeometry = {
  box: number;
  c: number;
  r: number;
  stroke: number;
  orbitR: number;
  track: string;
  elapsed: string | null;
  arcs: { key: string; color: string; d: string | null; x: number; y: number }[];
  labels: { x: number; y: number; l: string }[];
  dots: { key: string; x: number; y: number; r: number; ring: number; tone: "accent" | "accent2"; done: boolean }[];
  sat: { x: number; y: number; r: number; ring: number; core: number };
};

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Paths and positions for the dial; colours stay CSS variables in the component. */
export function dialGeometry(model: DialModel, nowMin: number, size: DialSize): DialGeometry {
  const s = DIAL_SIZES[size];
  const range: DialRange = { from: model.from, to: model.to };
  const a0 = ang(model.from, range);
  const a1 = ang(model.to, range);
  const now = clampMin(nowMin, range);
  const aNow = ang(now, range);
  const labels: DialGeometry["labels"] = [];
  if (s.labelR) {
    for (let m = model.from; m <= model.to; m += 180) {
      const [x, y] = pt(s.c, ang(m, range), s.labelR);
      labels.push({ x: r1(x), y: r1(y), l: String(Math.floor(m / 60)).padStart(2, "0") });
    }
  }
  const [sx, sy] = pt(s.c, aNow, s.r);
  return {
    box: s.box,
    c: s.c,
    r: s.r,
    stroke: s.stroke,
    orbitR: s.orbitR,
    track: arc(s.c, s.r, a0, a1),
    elapsed: aNow - a0 > 0.5 ? arc(s.c, s.r, a0, aNow) : null,
    arcs: model.arcs.map((x) => {
      const [px, py] = pt(s.c, midAngle(x.from, x.to, range), s.r);
      return { key: x.key, color: x.color, d: blockArc(s.c, s.r, x.from, x.to, s.inset, range), x: r1(px), y: r1(py) };
    }),
    labels,
    dots: model.dots.map((d) => {
      const [x, y] = pt(s.c, ang(d.at, range), s.dotR);
      return { key: d.key, x: r1(x), y: r1(y), r: d.next ? s.nextDot : s.dot, ring: d.next ? s.nextRing : 0, tone: d.tone, done: !!d.done };
    }),
    sat: { x: r1(sx), y: r1(sy), r: s.sat, ring: s.satRing, core: s.core },
  };
}
