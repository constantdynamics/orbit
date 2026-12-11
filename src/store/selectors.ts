// Memoised derivations over the db. Collections are replaced (not mutated) on
// every write, so object identity is a safe cache key.
import { occurrencesBetween, type AgendaSource } from "@/domain/agenda";
import type { Collections, DateKey, Occurrence } from "@/domain/types";

const occCache = new WeakMap<object, Map<string, Occurrence[]>>();

/** Stand-in key when no free-day prefs are passed. */
const NO_FREE_DAYS = {};

/** Cache key object for the four collections the agenda reads, plus the free-day prefs. */
const agendaKeys = new WeakMap<object, WeakMap<object, WeakMap<object, WeakMap<object, WeakMap<object, object>>>>>();
function agendaToken(src: AgendaSource): object {
  let a = agendaKeys.get(src.moments);
  if (!a) agendaKeys.set(src.moments, (a = new WeakMap()));
  let b = a.get(src.exceptions);
  if (!b) a.set(src.exceptions, (b = new WeakMap()));
  let c = b.get(src.categories);
  if (!c) b.set(src.categories, (c = new WeakMap()));
  let e = c.get(src.prepChecks);
  if (!e) c.set(src.prepChecks, (e = new WeakMap()));
  // Free days change which routine occurrences exist, so they are part of the key.
  const fd: object = src.meta?.settings?.freeDays ?? NO_FREE_DAYS;
  let tok = e.get(fd);
  if (!tok) e.set(fd, (tok = {}));
  return tok;
}

export function occurrencesRange(db: AgendaSource, from: DateKey, to: DateKey): Occurrence[] {
  const tok = agendaToken(db);
  let m = occCache.get(tok);
  if (!m) occCache.set(tok, (m = new Map()));
  const key = `${from}|${to}`;
  let v = m.get(key);
  if (!v) {
    v = occurrencesBetween(db, from, to);
    m.set(key, v);
  }
  return v;
}

export function occurrencesForDay(db: AgendaSource, date: DateKey): Occurrence[] {
  return occurrencesRange(db, date, date);
}

export const liveValues = <T extends { deletedAt: string | null }>(rec: Record<string, T>): T[] =>
  Object.values(rec).filter((d) => !d.deletedAt);

export function sortedLists(db: Collections) {
  return liveValues(db.lists).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, "nl"));
}

export function sortedCategories(db: Collections) {
  return liveValues(db.categories).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, "nl"));
}

/** Everything in the trash (tombstoned within the last 30 days), newest first. */
export function trashItems(db: Collections) {
  const cutoff = Date.now() - 30 * 86_400_000;
  const out: { coll: "tasks" | "moments" | "lists" | "notes" | "goals" | "rewards"; id: string; title: string; deletedAt: string }[] = [];
  for (const x of Object.values(db.tasks)) if (x.deletedAt && Date.parse(x.deletedAt) > cutoff) out.push({ coll: "tasks", id: x.id, title: x.title, deletedAt: x.deletedAt });
  for (const x of Object.values(db.moments)) if (x.deletedAt && Date.parse(x.deletedAt) > cutoff) out.push({ coll: "moments", id: x.id, title: x.title, deletedAt: x.deletedAt });
  for (const x of Object.values(db.lists)) if (x.deletedAt && Date.parse(x.deletedAt) > cutoff) out.push({ coll: "lists", id: x.id, title: x.name, deletedAt: x.deletedAt });
  const firstLine = (s: unknown) => (typeof s === "string" ? s.trim().split("\n")[0].slice(0, 80) : "");
  for (const x of Object.values(db.notes)) if (x.deletedAt && Date.parse(x.deletedAt) > cutoff && typeof x.text === "string") out.push({ coll: "notes", id: x.id, title: firstLine(x.text), deletedAt: x.deletedAt });
  for (const x of Object.values(db.goals)) if (x.deletedAt && Date.parse(x.deletedAt) > cutoff && typeof x.title === "string") out.push({ coll: "goals", id: x.id, title: x.title, deletedAt: x.deletedAt });
  for (const x of Object.values(db.rewards)) if (x.deletedAt && Date.parse(x.deletedAt) > cutoff && typeof x.title === "string") out.push({ coll: "rewards", id: x.id, title: x.title, deletedAt: x.deletedAt });
  return out.sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : -1));
}
