"use client";
import { useState } from "react";
import { dateKey, hhmmOf } from "@/domain/dates";
import { native } from "@/native/bridge";
import { actions } from "@/store/actions";
import { useDb, useNow, useSettings, useTimer, useToday } from "@/store/hooks";
import { Button, Chip, Field, Icon, IconButton } from "@/ui/kit";
import { Panel } from "@/ui/shell/Panel";
import { clock, timerProgress, timerRemainingMs } from "@/ui/shell/timer";

const PRESETS = [15, 25, 45, 60];

function Ring({ value, children }: { value: number; children: React.ReactNode }) {
  const r = 120;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative mx-auto" style={{ width: 272, height: 272 }}>
      <svg viewBox="0 0 272 272" width="272" height="272" aria-hidden="true">
        <circle cx="136" cy="136" r={r} fill="none" stroke="color-mix(in srgb, var(--accent) 18%, transparent)" strokeWidth="10" />
        <circle cx="136" cy="136" r={r} fill="none" stroke="var(--accent)" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${c * Math.max(0.001, value)} ${c}`} transform="rotate(-90 136 136)" style={{ transition: "stroke-dasharray .5s linear" }} />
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
      <Panel title="Focus" sub={timer.label}>
        <Ring value={timerProgress(timer, now)}>
          <div>
            <p className="m-0 display tnum font-semibold" style={{ fontSize: "3.5rem", lineHeight: 1 }}>
              {clock(left)}
            </p>
            <p className="m-0 mt-2 text-sm text-text2 tnum">{running ? `Klaar om ${hhmmOf(timer.endsMs)}` : "Gepauzeerd"}</p>
          </div>
        </Ring>
        <div className="flex flex-wrap justify-center gap-2">
          {running ? (
            <Button variant="primary" icon="pause" onClick={() => actions.pauseTimer()}>
              Pauze
            </Button>
          ) : (
            <Button variant="primary" icon="play" onClick={() => actions.resumeTimer()}>
              Doorgaan
            </Button>
          )}
          <Button variant="secondary" icon="plus" onClick={() => actions.extendTimer(5)}>
            5 min
          </Button>
          {timer.taskId ? (
            <Button variant="secondary" icon="check" onClick={() => actions.stopTimer(true, { completeTask: true })}>
              Klaar
            </Button>
          ) : null}
          <IconButton icon="stop" label="Stop" onClick={() => actions.stopTimer(false)} />
        </div>
      </Panel>
    );
  }

  return (
    <Panel title="Focus" sub={focusedToday ? `Vandaag ${focusedToday} min gefocust` : "Eén ding tegelijk"}>
      <Ring value={0}>
        <div>
          <p className="m-0 display tnum font-semibold" style={{ fontSize: "3.5rem", lineHeight: 1 }}>
            {clock(minutes * 60_000)}
          </p>
          <p className="m-0 mt-2 text-sm text-text2">minuten focus</p>
        </div>
      </Ring>
      <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="Duur">
        {PRESETS.map((m) => (
          <Chip key={m} active={minutes === m} onClick={() => setMinutes(m)}>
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
        <section aria-labelledby="sessies">
          <h2 id="sessies" className="label mb-1">
            Vandaag
          </h2>
          <ul className="m-0 p-0 list-none divide">
            {doneToday
              .sort((a, b) => (a.endedAt < b.endedAt ? 1 : -1))
              .map((s) => (
                <li key={s.id} className="flex items-center gap-3 min-h-11 text-sm">
                  <Icon name={s.completed ? "check-circle" : "timer"} size={18} className={s.completed ? "text-accent" : "text-text3"} />
                  <span className="flex-1 truncate">{s.label}</span>
                  <span className="text-text2 tnum">{s.minutes} min</span>
                </li>
              ))}
          </ul>
        </section>
      ) : null}
    </Panel>
  );
}
