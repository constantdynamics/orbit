"use client";
import type { CSSProperties } from "react";
import { countdown, countdownColor } from "@/domain/countdown";
import { useNow, useSettings } from "@/store/hooks";
import { cx, Icon } from "@/ui/kit";

/**
 * "Begint over 25 min" before a timed task or appointment. Hidden outside the window
 * (Instellingen → Aftellen) and once it has started. Its colour runs from the accent
 * through amber (15 min) to red (the start).
 */
export function Countdown({ startMs, className }: { startMs: number; className?: string }) {
  const prefs = useSettings().countdown;
  const now = useNow(15_000).getTime();
  if (!prefs.show) return null;
  const c = countdown(startMs, now, prefs.windowMin);
  if (!c) return null;
  return (
    <span className={cx("countdown", className)} data-stage={c.stage} style={{ ["--cd" as string]: countdownColor(c.minutes, prefs.windowMin) } as CSSProperties}>
      <Icon name="clock-countdown" size={14} />
      {c.label}
    </span>
  );
}
