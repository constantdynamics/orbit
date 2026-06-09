import { daysCalendar } from "../time";
import type { EnergyLevel, EngineWeights, HistoryEvent, ScoreFactor, UserContext } from "../types";
import type { Candidate } from "./candidates";

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const energyNum = (e: EnergyLevel) => (e === "low" ? 1 : e === "medium" ? 2 : 3);

function fTimeFit(c: Candidate, ctx: UserContext): number {
  const est = c.estimatedMinutes;
  const avail = ctx.availableMinutes;
  if (est == null) return 0.6;
  if (est > avail) return clamp01(0.5 - ((est - avail) / Math.max(15, avail)) * 0.5);
  return clamp01(0.5 + 0.5 * (est / Math.max(1, avail)));
}

function fUrgency(c: Candidate, ctx: UserContext): number {
  if (c.kind !== "task") return 0;
  if (!c.deadline) return clamp01(0.2 + (c.priority === "high" ? 0.1 : 0));
  const d = daysCalendar(c.deadline, new Date(ctx.now));
  let base = d < 0 ? 1 : d === 0 ? 0.9 : d === 1 ? 0.7 : d <= 3 ? 0.5 : d <= 7 ? 0.3 : 0.15;
  if (c.priority === "high") base += 0.1;
  else if (c.priority === "low") base -= 0.05;
  return clamp01(base);
}

function fHabitNeed(c: Candidate): number {
  if (c.kind !== "habit") return 0;
  const days = Math.min(c.daysSinceDone ?? 0, 6);
  const gap = c.weeklyGap ?? 0;
  return clamp01(0.4 + 0.1 * gap + 0.07 * days);
}

function fEnergyMatch(c: Candidate, ctx: UserContext): number {
  const cost = energyNum(c.energyCost ?? "medium");
  const energy = energyNum(ctx.energy);
  const over = Math.max(0, cost - energy);
  return clamp01(1 - Math.abs(cost - energy) * 0.2 - over * 0.3);
}

function fTimeOfDayFit(c: Candidate, ctx: UserContext): number {
  if (c.plannedStart) return 0.85;
  if (!c.preferredTimeOfDay) return 0.5;
  return c.preferredTimeOfDay.includes(ctx.timeOfDay) ? 0.9 : 0.35;
}

function fWeatherFit(c: Candidate, ctx: UserContext): number {
  if (!c.outdoor) return 0.5;
  if (!ctx.weather) return 0.5;
  const base = ctx.weather.summary === "good" ? 0.9 : ctx.weather.summary === "ok" ? 0.6 : 0.15;
  return ctx.weather.isDay ? base : base * 0.6;
}

function fVariety(c: Candidate, history: HistoryEvent[]): number {
  const recent = history.slice(-25);
  let count = 0;
  let rejected = 0;
  for (const e of recent) {
    if (e.refId === c.refId) {
      count++;
      if (e.type === "suggestion_rejected") rejected++;
    }
  }
  return clamp01(1 - count * 0.18 - rejected * 0.35);
}

function fMood(c: Candidate, ctx: UserContext): number {
  const cost = c.energyCost ?? "medium";
  if (ctx.mood === "no_zin") {
    const v = cost === "low" ? 0.9 : cost === "medium" ? 0.5 : 0.15;
    return clamp01(v + (c.kind === "fallback" ? 0.05 : 0));
  }
  if (ctx.mood === "good") return cost === "high" ? 0.8 : cost === "medium" ? 0.7 : 0.55;
  return 0.6;
}

// Pick the most *distinctive* factor to explain the suggestion (drives the reason + learning).
function pickReasonFactor(c: Candidate, ctx: UserContext, raw: Record<ScoreFactor, number>): ScoreFactor {
  if (c.kind === "task" && raw.urgency >= 0.65) return "urgency";
  if (c.kind === "habit" && raw.habitNeed >= 0.55) return "habitNeed";
  if (c.outdoor && ctx.weather && raw.weatherFit >= 0.85) return "weatherFit";
  if (ctx.mood === "no_zin") return "mood";
  if (c.plannedStart) return "timeOfDayFit";
  if (raw.energyMatch <= 0.5 || ctx.energy !== "medium") return "energyMatch";
  if (raw.timeFit >= 0.8) return "timeFit";
  let best = -Infinity;
  let f: ScoreFactor = "timeFit";
  (Object.keys(raw) as ScoreFactor[]).forEach((k) => {
    if (raw[k] > best) {
      best = raw[k];
      f = k;
    }
  });
  return f;
}

export type ScoreResult = {
  score: number;
  breakdown: Record<ScoreFactor, number>;
  dominant: ScoreFactor;
};

export function scoreCandidate(
  c: Candidate,
  ctx: UserContext,
  weights: EngineWeights,
  history: HistoryEvent[],
): ScoreResult {
  const raw: Record<ScoreFactor, number> = {
    timeFit: fTimeFit(c, ctx),
    urgency: fUrgency(c, ctx),
    habitNeed: fHabitNeed(c),
    energyMatch: fEnergyMatch(c, ctx),
    timeOfDayFit: fTimeOfDayFit(c, ctx),
    weatherFit: fWeatherFit(c, ctx),
    variety: fVariety(c, history),
    mood: fMood(c, ctx),
  };
  const breakdown = {} as Record<ScoreFactor, number>;
  let score = 0;
  (Object.keys(raw) as ScoreFactor[]).forEach((k) => {
    const contrib = raw[k] * weights[k];
    breakdown[k] = contrib;
    score += contrib;
  });
  return { score, breakdown, dominant: pickReasonFactor(c, ctx, raw) };
}
