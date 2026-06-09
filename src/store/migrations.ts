import type { AppState } from "@/domain/types";

// Versioned, defensive migration. Never throws; unknown/corrupt → null (falls back to seed).
export function migrate(raw: unknown): Partial<AppState> | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Partial<AppState> & { version?: number };
  // v1 is the baseline. Future versions transform here based on data.version.
  return data;
}
