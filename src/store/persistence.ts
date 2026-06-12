import type { AppState } from "@/domain/types";
import { migrate } from "./migrations";

export interface Persistence {
  loadAll(): Promise<Partial<AppState> | null>;
  /** Persist a committed change. Adapters decide granularity (whole-blob cache vs per-row cloud). */
  commit(prev: AppState, next: AppState): void;
  subscribe?(apply: (patch: Partial<AppState>) => void): () => void;
  clear?(): void;
}

const CACHE_KEY = "orbit:state:v1";

// Local cache: stores the whole state blob (debounced). Offline-first + instant boot.
export function createLocalCache(debounceMs = 400): Persistence {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: AppState | null = null;

  const flush = () => {
    if (!pending) return;
    try {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { hydrated, syncStatus, ...persist } = pending;
      localStorage.setItem(CACHE_KEY, JSON.stringify(persist));
    } catch {
      /* quota / serialization issues are non-fatal */
    }
    pending = null;
  };

  // Flush synchronously when the app is backgrounded/closed, or the debounce
  // window drops the very last change (tick something → swipe the app away).
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flush();
    });
  }

  return {
    async loadAll() {
      if (typeof window === "undefined") return null;
      try {
        const raw = localStorage.getItem(CACHE_KEY);
        if (!raw) return null;
        return migrate(JSON.parse(raw));
      } catch {
        return null;
      }
    },
    commit(_prev, next) {
      if (typeof window === "undefined") return;
      pending = next;
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, debounceMs);
    },
    clear() {
      try {
        localStorage.removeItem(CACHE_KEY);
      } catch {
        /* ignore */
      }
    },
  };
}
