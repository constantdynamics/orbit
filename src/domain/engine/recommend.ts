import { makeId } from "../ids";
import type { EngineWeights, ScoreFactor, Suggestion, UserContext } from "../types";
import { buildCandidates, type Candidate, type EngineSnapshot } from "./candidates";
import { buildReason } from "./reasons";
import { scoreCandidate } from "./scoring";

function toSuggestion(
  c: Candidate,
  score: number,
  breakdown: Record<ScoreFactor, number>,
  dominant: ScoreFactor,
  ctx: UserContext,
): Suggestion {
  const est = c.estimatedMinutes;
  return {
    id: makeId("sug"),
    kind: c.kind,
    refId: c.refId,
    title: c.title,
    icon: c.icon,
    estimatedMinutes: est,
    score,
    breakdown,
    dominantFactor: dominant,
    reason: buildReason(c, ctx, dominant),
    checklist: c.checklist,
    suggestedTimerMinutes: est != null && est > 1 && est <= 180 ? est : undefined,
  };
}

export function recommend(
  snapshot: EngineSnapshot,
  ctx: UserContext,
  weights: EngineWeights,
  limit = 4,
): Suggestion[] {
  const scored = buildCandidates(snapshot, ctx).map((c) => ({
    c,
    ...scoreCandidate(c, ctx, weights, snapshot.history),
  }));
  scored.sort((a, b) => b.score - a.score);

  const seen = new Set<string>();
  const out: Suggestion[] = [];
  for (const s of scored) {
    if (seen.has(s.c.refId)) continue;
    seen.add(s.c.refId);
    out.push(toSuggestion(s.c, s.score, s.breakdown, s.dominant, ctx));
    if (out.length >= limit) break;
  }
  return out;
}
