"use client";
import { actions } from "@/store/actions";
import { useNow, useTimer } from "@/store/hooks";
import { Icon, IconButton, ProgressBar } from "@/ui/kit";
import { routeHref } from "./router";
import { clock, timerProgress, timerRemainingMs } from "./timer";

/** Compact running-timer bar, shown everywhere except on the Focus screen. */
export function TimerDock() {
  const timer = useTimer();
  const now = useNow(1000).getTime();
  if (!timer) return null;
  const running = timer.status === "running";
  const left = clock(timerRemainingMs(timer, now));
  return (
    <div className="dock">
      <div className="card flex items-center gap-3" style={{ padding: "10px 10px 10px 14px", background: "var(--surface2)" }}>
        <a href={routeHref("/focus")} className="flex-1 min-w-0 flex items-center gap-3 no-underline text-text" aria-label={`Focus: ${timer.label}, nog ${left}. Open de timer`}>
          <Icon name={timer.icon ?? "timer"} size={22} className="text-accent" />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span className="display tnum text-lg font-semibold">{left}</span>
              <span className="text-xs text-text2">{running ? "Focus" : "Gepauzeerd"}</span>
            </span>
            <span className="block truncate text-sm text-text2">{timer.label}</span>
            <ProgressBar value={timerProgress(timer, now)} className="mt-1.5" />
          </span>
        </a>
        {running ? (
          <IconButton icon="pause" label="Pauze" tonal onClick={() => actions.pauseTimer()} />
        ) : (
          <IconButton icon="play" label="Doorgaan" tonal onClick={() => actions.resumeTimer()} />
        )}
        <IconButton icon="stop" label="Stop" onClick={() => actions.stopTimer(false)} />
      </div>
    </div>
  );
}
