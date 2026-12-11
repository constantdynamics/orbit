// When "Welkom bij Orbit" shows (pure; relative imports only, vitest has no "@/" alias).
import type { Collections } from "../../domain/types";

/** No live task or moment yet: a fresh device. */
export const isFresh = (db: Pick<Collections, "tasks" | "moments">): boolean =>
  !Object.values(db.tasks).some((t) => !t.deletedAt) && !Object.values(db.moments).some((m) => !m.deletedAt);

/**
 * A week link added on a fresh device makes it non-fresh, but the shell shows that sheet
 * INSTEAD of Welcome and promises Welcome afterwards: remember that the device was fresh.
 */
let afterWeekImport = false;

/** Call right before a week link is added (WeekImportSheet). */
export function keepWelcomeAfterImport(db: Pick<Collections, "tasks" | "moments">, onboarded: boolean): void {
  if (!onboarded && isFresh(db)) afterWeekImport = true;
}

export type WelcomeState = {
  migration: unknown;
  sync: { phase: string };
  db: Pick<Collections, "tasks" | "moments"> & { meta: { settings: { onboarded: boolean } } };
};

/** First run on a fresh device (or one that only just added its fixed week from a link). */
export function welcomeVisible(s: WelcomeState): boolean {
  return !s.migration && s.sync.phase === "off" && !s.db.meta.settings.onboarded && (afterWeekImport || isFresh(s.db));
}

/** Tests only. */
export function resetWelcomeGate(): void {
  afterWeekImport = false;
}
