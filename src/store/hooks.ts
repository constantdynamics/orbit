"use client";

import { useSyncExternalStore } from "react";
import type { AppState } from "@/domain/types";
import { actions, type Actions } from "./actions";
import { store } from "./instance";

// Selectors must return primitives or stable references (immutable updates keep refs
// for unchanged slices) to avoid useSyncExternalStore re-render loops.
export function useStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getState()),
    () => selector(store.getServerSnapshot()),
  );
}

export function useActions(): Actions {
  return actions;
}

export function useHydrated(): boolean {
  return useStore((s) => s.hydrated);
}

export function useSyncStatus() {
  return useStore((s) => s.syncStatus);
}
