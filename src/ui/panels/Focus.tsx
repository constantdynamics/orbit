"use client";
import { useState } from "react";
import { dateKey, hhmmOf } from "@/domain/dates";
import { native } from "@/native/bridge";
import { actions } from "@/store/actions";
import { useDb, useNow, useSettings, useTimer, useToday } from "@/store/hooks";
import { Button, Chip, Field, Icon } from "@/ui/kit";
import { arc, pt } from "@/ui/kit/orbit";
import { Panel } from "@/ui/shell/Panel";
import { clock, timerProgress, timerRemainingMs } from "@/ui/shell/timer";

const PRESETS = [15, 25, 45, 60];
const C = 130;
const R = 112;

/**
 * The focus ring (SPEC §6e): a thick surface2 track, a dashed inner orbit and a solid
 * accent-2 satellite; while running, an accent arc grows clockwise from 12 o'clock with the
 * satellite riding at its head. Crisp shapes only, no glow (DECISIONS 2).
 */
function Ring({ value, children }: { value: number; children: React.ReactNode }) {
  const v = Math.max(0, Math.min(1, value));
  const deg = v * 360;
  const [sx, sy] = pt(C, deg, R);
  return (
    <div className="focus-ring">
      <svg viewBox="0 0 260 260" width="260" height="260" aria-hidden="true">
        <circle cx={C} cy={C} r={R} fill="none" stroke="var(--surface2)" strokeWidth="14" />
        <circle cx={C} cy={C} r="86" fill="none" stroke="var(--line-strong)" strokeWidth="1.5" strokeDasharray="2 7" />
        {v > 0.002 ? <path d={arc(C, R, 0, Math.min(deg, 359.9))} fill="none" stroke="var(--accent)" strokeWidth="14" strokeLinecap="round" /> : null}
        <circle cx={sx} cy={sy} r="9" fill="var(--accent2)" stroke="var(--bg)" strokeWidth="2.5" paintOrder="stroke" />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}

export function Focus() {
  const timer = useTimer();
  const settings = useSettings();
  const db = useDb();
  const today = useToday();
  const now = useNow(1000).getTime();
  const [minutes, setMinutes] = useState(settings.focusMinutes);
  const [label, setLabel] = useState("");

  const doneToday = Object.values(db.sessions).filter((s) => !s.deletedAt && dateKey(new Date(s.endedAt)) === today);
  const focusedToday = doneToday.reduce((n, s) => n + s.minutes, 0);

  if (timer) {
    const running = timer.status === "running";
    const left = timerRemainingMs(timer, now);
    return (
      <Panel title="Focus" sub={timer.label === "Focus" ? "Eén ding tegelijk. De rest wacht wel." : timer.label} className="focus-panel" stackGap="1.5rem">
        <Ring value={timerProgress(timer, now)}>
          <div>
            <p className="focus-clock tnum" aria-live="off">
              {clock(left)}
            </p>
            <p className="m-0 mt-1 text-sm text-text2 tnum">{running ? `Klaar om ${hhmmOf(timer.endsMs)}` : "Gepauzeerd"}</p>
          </div>
        </Ring>
        <div className="flex flex-col gap-3">
          <div className="flex gap-3">
            {running ? (
              <Button variant="primary" icon="pause" className="flex-1" onClick={() => actions.pauseTimer()}>
                Pauze
              </Button>
            ) : (
              <Button variant="primary" icon="play" className="flex-1" onClick={() => actions.resumeTimer()}>
                Doorgaan
              </Button>
            )}
            <Button variant="secondary" icon="stop" className="flex-1" onClick={() => actions.stopTimer(false)}>
              Stop
            </Button>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="tonal" size="sm" icon="plus" onClick={() => actions.extendTimer(5)}>
              5 min
            </Button>
            {timer.taskId ? (
              <Button variant="tonal" size="sm" icon="check" onClick={() => actions.stopTimer(true, { completeTask: true })}>
                Klaar
              </Button>
            ) : null}
          </div>
        </div>
      </Panel>
    );
  }

  return (
    <Panel title="Focus" sub={focusedToday ? `Vandaag ${focusedToday} min gefocust` : "Eén ding tegelijk. De rest wacht wel."} className="focus-panel" stackGap="1.5rem">
      <Ring value={0}>
        <div>
          <p className="focus-clock tnum">{clock(minutes * 60_000)}</p>
          <p className="m-0 mt-1 text-sm text-text2">minuten focus</p>
        </div>
      </Ring>
      <div className="grid grid-cols-4 gap-2.5" role="group" aria-label="Duur">
        {PRESETS.map((m) => (
          <Chip key={m} active={minutes === m} className="focus-preset tnum" onClick={() => setMinutes(m)}>
            {m} min
          </Chip>
        ))}
      </div>
      <Field label="Waar werk je aan? (optioneel)">
        <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Bijv. Offerte schrijven" />
      </Field>
      <Button
        variant="primary"
        icon="play"
        block
        onClick={() => {
          native.haptic("success");
          actions.startTimer({ label: label.trim() || "Focus", minutes, icon: "timer" });
        }}
      >
        Start
      </Button>
      {doneToday.length ? (
        <section aria-labelledby="sessies" className="card focus-sessions">
          <h2 id="sessies" className="card-title">
            <Icon name="timer" size={22} />
            Vandaag
          </h2>
          <ul className="m-0 mt-2 p-0 list-none divide">
            {doneToday
              .sort((a, b) => (a.endedAt < b.endedAt ? 1 : -1))
              .map((s) => (
                <li key={s.id} className="flex items-center gap-3 min-h-12">
                  <Icon name={s.completed ? "check-circle" : "timer"} size={20} className={s.completed ? "text-accent" : "text-text2"} />
                  <span className="flex-1 truncate">{s.label}</span>
                  <span className="text-sm text-text2 tnum">{s.minutes} min</span>
                </li>
              ))}
          </ul>
        </section>
      ) : null}
    </Panel>
  );
}
