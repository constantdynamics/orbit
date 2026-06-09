import { seedState } from "@/domain/seed";
import type { AppState } from "@/domain/types";

// Stable, frozen snapshot used for SSR + the very first client render (hydrated:false),
// so server and client markup match → no hydration mismatch.
const SERVER_SNAPSHOT: AppState = Object.freeze(seedState()) as AppState;

export type Store = {
  getState(): AppState;
  getServerSnapshot(): AppState;
  subscribe(listener: () => void): () => void;
  dispatch(updater: (s: AppState) => AppState): void;
  hydrate(patch: Partial<AppState>): void;
  setSyncStatus(status: AppState["syncStatus"]): void;
  /** Called after every committed change (prev,next) — wired to persistence/cloud. */
  onCommit: ((prev: AppState, next: AppState) => void) | null;
};

export function createStore(): Store {
  let state: AppState = SERVER_SNAPSHOT;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());

  const store: Store = {
    onCommit: null,
    getState: () => state,
    getServerSnapshot: () => SERVER_SNAPSHOT,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch(updater) {
      const prev = state;
      const next = updater(prev);
      if (next === prev) return;
      state = next;
      store.onCommit?.(prev, next);
      notify();
    },
    hydrate(patch) {
      state = { ...state, ...patch, hydrated: true };
      notify();
    },
    setSyncStatus(status) {
      if (state.syncStatus === status) return;
      state = { ...state, syncStatus: status };
      notify();
    },
  };
  return store;
}
