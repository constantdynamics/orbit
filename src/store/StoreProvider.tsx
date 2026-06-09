"use client";

import { useEffect } from "react";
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
        // Cloud sync attaches itself lazily (no-op when unconfigured).
        void import("@/lib/sync").then((m) => m.initCloudSync?.()).catch(() => {});
      })
      .catch(() => store.hydrate({}));

    return () => {
      cancelled = true;
    };
  }, []);

  return <>{children}</>;
}
