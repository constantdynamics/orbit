import type { TimerState } from "@/domain/types";

export function timerRemainingMs(t: TimerState, nowMs: number): number {
  return Math.max(0, t.status === "running" ? t.endsMs - nowMs : t.remainingMs);
}

/** 1500000 → "25:00"; over an hour → "1:05:00". */
export function clock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? `${h}:` : ""}${mm.padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function timerProgress(t: TimerState, nowMs: number): number {
  const total = t.durationMin * 60_000;
  return total ? 1 - timerRemainingMs(t, nowMs) / total : 0;
}
