// List planets (Taken, SPEC §6b): per list its colour, ring and counts. Pure: no React,
// no store, relative imports only (vitest has no "@/" alias).
import { isLive, isOpen, isOverdue, smartListOf } from "../../domain/tasks";
import type { DateKey, ID, SmartListId, Task, TaskList } from "../../domain/types";

export type PlanetKind = "smart" | "tasks" | "shopping";

export type PlanetStat = {
  id: string;
  name: string;
  icon: string;
  /** Concrete colour (smart lists) or "var(--accent)" for an own list without colour. */
  color: string;
  /** Smart lists are ringed planets; own lists are plain dots. */
  ring: boolean;
  kind: PlanetKind;
  /** Open tasks in the list. */
  open: number;
  /** Open tasks whose date has passed. */
  overdue: number;
  /** Tasks completed today (DECISIONS 13). */
  done: number;
};

/** Smart planets: fixed colours, palette-independent (SPEC §1.5). */
export const SMART_PLANETS: { id: SmartListId; name: string; icon: string; color: string }[] = [
  { id: "vandaag", name: "Vandaag", icon: "sun-horizon", color: "#FFB648" },
  { id: "binnenkort", name: "Binnenkort", icon: "calendar-dots", color: "#7CC4FF" },
  { id: "ooit", name: "Ooit", icon: "planet", color: "#B9A6FF" },
];

export const ACCENT_PLANET = "var(--accent)";

/**
 * Counts for every planet.
 * - Smart lists: open = the tasks shown in that smart list (Vandaag includes overdue).
 *   Done = tasks completed today; only Vandaag has a natural "done today" (it matches the
 *   "Vandaag gedaan" section, so it counts every task completed today), Binnenkort and Ooit get 0.
 * - Own lists (live only, in `order`): open, overdue and completed-today tasks with that listId.
 * `dateOf` turns a doneAt ISO timestamp into a local DateKey.
 */
export function listStats(
  tasks: Record<ID, Task>,
  lists: Record<ID, TaskList>,
  today: DateKey,
  dateOf: (iso: string) => DateKey,
): { smart: PlanetStat[]; own: PlanetStat[] } {
  const smart = new Map<SmartListId, PlanetStat>(
    SMART_PLANETS.map((s) => [s.id, { id: s.id, name: s.name, icon: s.icon, color: s.color, ring: true, kind: "smart", open: 0, overdue: 0, done: 0 }]),
  );
  const ownLists = Object.values(lists)
    .filter(isLive)
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, "nl"));
  const own = new Map<ID, PlanetStat>(
    ownLists.map((l) => [l.id, { id: l.id, name: l.name, icon: l.icon, color: l.color || ACCENT_PLANET, ring: false, kind: l.kind, open: 0, overdue: 0, done: 0 }]),
  );

  for (const t of Object.values(tasks)) {
    if (t.deletedAt) continue;
    const mine = t.listId ? own.get(t.listId) : undefined;
    if (isOpen(t)) {
      const s = smart.get(smartListOf(t, today))!;
      s.open++;
      const late = isOverdue(t, today);
      if (late) s.overdue++;
      if (mine) {
        mine.open++;
        if (late) mine.overdue++;
      }
    } else if (t.doneAt && dateOf(t.doneAt) === today) {
      smart.get("vandaag")!.done++;
      if (mine) mine.done++;
    }
  }
  return { smart: [...smart.values()], own: [...own.values()] };
}

/**
 * The counts in words ("3 open, 1 te laat, 2 vandaag gedaan"): the chip's description and
 * tooltip. The chip's name stays its visible text (list name + open count).
 */
export function planetSummary(p: Pick<PlanetStat, "open" | "overdue" | "done">): string {
  const parts = [`${p.open} open`];
  if (p.overdue) parts.push(`${p.overdue} te laat`);
  if (p.done) parts.push(`${p.done} vandaag gedaan`);
  return parts.join(", ");
}
