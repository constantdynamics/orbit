"use client";
import { actions } from "@/store/actions";
import { useNow, useTimer } from "@/store/hooks";
import { Icon, IconButton, ProgressBar } from "@/ui/kit";
import { routeHref } from "./router";
import { clock, timerProgress, timerRemainingMs } from "./timer";

/**
 * Running-timer pill, floating 8px above the nav (phone) or bottom right (laptop).
 * Shown everywhere except where the timer is already on screen (Focus, Vandaag).
 */
export function TimerDock() {
  const timer = useTimer();
  const now = useNow(1000).getTime();
  if (!timer) return null;
  const running = timer.status === "running";
  const left = clock(timerRemainingMs(timer, now));
  return (
    <div className="dock">
      <div className="pill-float dock-pill">
        <a href={routeHref("/focus")} className="dock-link" aria-label={`Focus: ${timer.label}, nog ${left}. Open de timer`}>
          <span className="bubble text-accent" aria-hidden="true">
            <Icon name={timer.icon ?? "timer"} size={18} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate tnum font-medium">
              {running ? "Focus" : "Gepauzeerd"} · {left} · {timer.label}
            </span>
            <ProgressBar value={timerProgress(timer, now)} className="dock-progress" />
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
