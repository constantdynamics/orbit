import type { EngineWeights, ScoreFactor } from "../types";

export const defaultWeights: EngineWeights = {
  urgency: 1.3,
  habitNeed: 1.1,
  timeFit: 1.0,
  energyMatch: 1.0,
  mood: 0.9,
  timeOfDayFit: 0.7,
  variety: 0.7,
  weatherFit: 0.5,
};

const MIN_WEIGHT = 0.3;
const MAX_WEIGHT = 2.0;
const STEP = 0.04;

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

// Bounded, transparent nudge: reward/penalize the factor that drove the pick.
export function nudgeWeights(weights: EngineWeights, dominant: ScoreFactor, accepted: boolean): EngineWeights {
  const delta = accepted ? STEP : -STEP;
  return { ...weights, [dominant]: clamp(weights[dominant] + delta, MIN_WEIGHT, MAX_WEIGHT) };
}
