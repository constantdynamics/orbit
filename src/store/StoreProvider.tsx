"use client";

import { useEffect } from "react";
import { actions } from "./actions";
import { store } from "./instance";
import { createLocalCache, type Persistence } from "./persistence";

let booted = false;

export function StoreProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    if (booted) return;
    booted = true;

    const cache: Persistence = createLocalCache();
    // Wire persistence: every committed change is written to the local cache.
    store.onCommit = (prev, next) => cache.commit(prev, next);

    let cancelled = false;
    cache
      .loadAll()
      .then((patch) => {
        if (cancelled) return;
        store.hydrate(patch ?? {});
        actions.rolloverWeeklyHabits();
        // Cloud sync attaches itself lazily (no-op when unconfigured).
        void import("@/lib/sync").then((m) => m.initCloudSync?.()).catch(() => {});
      })
      .catch(() => store.hydrate({}));

    // Catch the week flipping while the app stays open (or in background):
    // cheap no-op check per minute + when the app returns to the foreground.
    // Registered once (booted guard), like the rest of this boot block.
    setInterval(() => actions.rolloverWeeklyHabits(), 60_000);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") actions.rolloverWeeklyHabits();
    });

    return () => {
      cancelled = true;
    };
  }, []);

  return <>{children}</>;
}
