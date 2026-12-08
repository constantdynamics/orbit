// Weekdoelen: score, tiers, closing a week and the spaarpot. Pure.
//
//   progress(goal) = min(done, target) / target            (partial count goals pro rata)
//   earned         = Σ points × progress
//   percent        = earned / Σ points × 100                (all points 0 ⇒ every goal weighs the same)
//   tier           = highest of goud/zilver/brons whose threshold ≤ percent
//   banked         = earned (rounded)  when percent ≥ minimum, else 0
//   spaarpot       = Σ banked of live closed weeks − Σ cost of live purchases
import { addWeeks, weekKey } from "./dates";
import type { DateKey, Goal, GoalPrefs, ISODateTime, Purchase, Tier, WeekGoalResult, WeekKey, WeekResult } from "./types";

type Live = { deletedAt: string | null; purged?: boolean };
export const isLive = (d: Live | null | undefined): boolean => !!d && !d.deletedAt && !d.purged;

const num = (n: unknown, fallback = 0) => (typeof n === "number" && Number.isFinite(n) ? n : fallback);
/** Absorbs float noise (3 × ⅓ = 0.999…) before comparing with a threshold. */
const clean = (x: number) => Math.round(x * 1e6) / 1e6;

export const TIER_LABEL: Record<Tier, string> = { geen: "Geen medaille", brons: "Brons", zilver: "Zilver", goud: "Goud" };

/** Target as a whole number ≥ 1 ("check" goals always 1). */
export function goalTarget(g: Pick<Goal, "kind" | "target">): number {
  if (g.kind === "check") return 1;
  return Math.max(1, Math.floor(num(g.target, 1)));
}

/** 0..1: how far one goal is. */
export function goalProgress(g: Pick<Goal, "kind" | "target" | "done">): number {
  const target = goalTarget(g);
  const done = Math.max(0, num(g.done));
  return Math.min(done, target) / target;
}

export const goalReached = (g: Pick<Goal, "kind" | "target" | "done">) => goalProgress(g) >= 1;

export function tierFor(percent: number, prefs: GoalPrefs): Tier {
  const p = clean(percent);
  if (p >= prefs.goud) return "goud";
  if (p >= prefs.zilver) return "zilver";
  if (p >= prefs.brons) return "brons";
  return "geen";
}

export type WeekScore = {
  /** Exact points earned (may be fractional). */
  earned: number;
  total: number;
  /** Exact percentage 0..100 (compare with thresholds). */
  exact: number;
  /** Rounded down, for display. */
  percent: number;
  tier: Tier;
  /** percent ≥ minimum: the week earns points. */
  earns: boolean;
  reached: number;
  count: number;
  items: WeekGoalResult[];
};

/** Live goals of one week in display order. */
export function goalsOfWeek(goals: Record<string, Goal> | Goal[], week: WeekKey): Goal[] {
  const list = Array.isArray(goals) ? goals : Object.values(goals);
  return list.filter((g) => isLive(g) && g.week === week).sort((a, b) => num(a.order) - num(b.order) || a.createdAt.localeCompare(b.createdAt));
}

/** Score of a set of goals (pass ONE week's live goals). */
export function scoreGoals(goals: Goal[], prefs: GoalPrefs): WeekScore {
  const live = goals.filter(isLive);
  let earned = 0;
  let total = 0;
  let progressSum = 0;
  let reached = 0;
  const items: WeekGoalResult[] = live.map((g) => {
    const p = goalProgress(g);
    const points = Math.max(0, num(g.points));
    earned += points * p;
    total += points;
    progressSum += p;
    if (p >= 1) reached++;
    return { title: g.title, kind: g.kind === "count" ? "count" : "check", target: goalTarget(g), done: Math.max(0, num(g.done)), points, earned: Math.round(points * p * 100) / 100 };
  });
  const exact = !live.length ? 0 : clean(total > 0 ? (earned / total) * 100 : (progressSum / live.length) * 100);
  return {
    earned: clean(earned),
    total,
    exact,
    percent: Math.floor(exact),
    tier: live.length ? tierFor(exact, prefs) : "geen",
    earns: live.length > 0 && exact >= prefs.minimum,
    reached,
    count: live.length,
    items,
  };
}

/**
 * The closed result of `week`, to be stored once. `banked` is the rounded score when the
 * minimum is met, else 0. The doc id is the week key.
 */
export function closeWeek(goals: Goal[], prefs: GoalPrefs, week: WeekKey, nowIso: ISODateTime): WeekResult {
  const s = scoreGoals(goals, prefs);
  const earned = Math.round(s.earned);
  return {
    id: week,
    createdAt: nowIso,
    updatedAt: nowIso,
    deletedAt: null,
    week,
    earned,
    total: s.total,
    percent: s.percent,
    tier: s.tier,
    minimum: prefs.minimum,
    banked: s.earns ? earned : 0,
    goals: s.items,
    closedAt: nowIso,
  };
}

/** Weeks before `today`'s week that have live goals but no result yet (oldest first). */
export function weeksToClose(goals: Record<string, Goal>, weeks: Record<string, WeekResult>, today: DateKey): WeekKey[] {
  const current = weekKey(today);
  const open = new Set<WeekKey>();
  for (const g of Object.values(goals)) {
    if (isLive(g) && typeof g.week === "string" && g.week < current && !weeks[g.week]) open.add(g.week);
  }
  return [...open].sort();
}

/** Points in the spaarpot. May be negative after two devices bought at once. */
export function bankBalance(weeks: Record<string, WeekResult>, purchases: Record<string, Purchase>): number {
  let n = 0;
  for (const w of Object.values(weeks)) if (isLive(w)) n += Math.max(0, num(w.banked));
  for (const p of Object.values(purchases)) if (isLive(p)) n -= Math.max(0, num(p.cost));
  return n;
}

export const canBuy = (balance: number, cost: number) => cost > 0 && balance >= cost;

/** Goal templates for `to` copied from the week before it: same titles/targets/points, progress reset. */
export function copyGoals(goals: Record<string, Goal>, to: WeekKey): Pick<Goal, "title" | "kind" | "target" | "points" | "order">[] {
  const prev = goalsOfWeek(goals, addWeeks(to, -1));
  const have = new Set(goalsOfWeek(goals, to).map((g) => g.title.trim().toLocaleLowerCase("nl")));
  return prev
    .filter((g) => !have.has(g.title.trim().toLocaleLowerCase("nl")))
    .map((g, i) => ({ title: g.title, kind: g.kind === "count" ? "count" : "check", target: goalTarget(g), points: Math.max(0, num(g.points)), order: i + 1 }));
}

/** "3 van 5" / "gedaan" style progress text for one goal. */
export function goalLabel(g: Pick<Goal, "kind" | "target" | "done">): string {
  if (g.kind !== "count") return goalReached(g) ? "Gedaan" : "Nog niet";
  return `${Math.max(0, Math.floor(num(g.done)))} van ${goalTarget(g)}`;
}
