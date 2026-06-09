import { defaultSettings, defaultWeekPlanner } from "@/domain/seed";
import type { AppState } from "@/domain/types";

// Versioned, defensive migration. Never throws; unknown/corrupt → null (falls back to seed).
export function migrate(raw: unknown): Partial<AppState> | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Partial<AppState> & { version?: number };
  // Backfill fields added after a user's blob was first written so older caches stay valid.
  return {
    ...data,
    settings: data.settings
      ? { ...defaultSettings, ...data.settings, theme: { ...defaultSettings.theme, ...(data.settings.theme ?? {}) } }
      : defaultSettings,
    weekPlanner: data.weekPlanner ?? defaultWeekPlanner(),
  };
}
