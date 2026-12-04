"use client";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { dateKey } from "@/domain/dates";
import type { DateKey } from "@/domain/types";
import { store } from "./instance";
import { occurrencesRange } from "./selectors";
import type { AppState } from "./store";

export function useApp<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getState()),
    () => selector(store.getServerSnapshot()),
  );
}

export const useDb = () => useApp((s) => s.db);
export const useSettings = () => useApp((s) => s.db.meta.settings);
export const useTimer = () => useApp((s) => s.db.meta.timer.timer);
export const useHydrated = () => useApp((s) => s.hydrated);

/** Current time, re-rendering every `everyMs` and whenever the app becomes visible. */
export function useNow(everyMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = setInterval(tick, everyMs);
    const vis = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("focus", tick);
    };
  }, [everyMs]);
  return now;
}

export function useToday(): DateKey {
  return dateKey(useNow(60_000));
}

export function useOccurrences(from: DateKey, to: DateKey) {
  const db = useDb();
  return useMemo(() => occurrencesRange(db, from, to), [db, from, to]);
}
