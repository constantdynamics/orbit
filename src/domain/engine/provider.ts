// The seam where a future LLM-backed provider can replace the deterministic engine.
import type { EngineWeights, Suggestion, UserContext } from "../types";
import type { EngineSnapshot } from "./candidates";
import { recommend } from "./recommend";

export type ProviderInput = {
  snapshot: EngineSnapshot;
  ctx: UserContext;
  weights: EngineWeights;
  limit?: number;
};

export interface SuggestionProvider {
  getSuggestions(input: ProviderInput): Promise<Suggestion[]>;
}

export class LocalSuggestionProvider implements SuggestionProvider {
  async getSuggestions({ snapshot, ctx, weights, limit }: ProviderInput): Promise<Suggestion[]> {
    return recommend(snapshot, ctx, weights, limit ?? 4);
  }
}

export const localProvider = new LocalSuggestionProvider();
