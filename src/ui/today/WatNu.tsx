"use client";
import { useEffect, useMemo, useState } from "react";
import { durationLabel, hhmmOf } from "@/domain/dates";
import type { NextStep } from "@/domain/next";
import type { Energy } from "@/domain/types";
import { isNative, native } from "@/native/bridge";
import { actions } from "@/store/actions";
import { useDb, useSettings, useTimer } from "@/store/hooks";
import { Button, Chip, Icon, IconButton, ProgressBar, Segmented, Sheet } from "@/ui/kit";
import { navigate } from "@/ui/shell/router";
import { clock, timerProgress, timerRemainingMs } from "@/ui/shell/timer";
import { useNextSteps } from "./useToday";

export const ENERGY_LABEL: Record<Energy, string> = { low: "Weinig energie", medium: "Energie normaal", high: "Veel energie" };
const TIME_CHOICES = [15, 30, 45, 60, 90, 120];

function freeLabel(min: number | null): string {
  if (min === null) return "Rest van de dag vrij";
  if (min < 1) return "Nu bezet";
  return `${durationLabel(min)} vrij`;
}

/** The hero card: the best next step, or the running timer. */
export function WatNu({ nowMs }: { nowMs: number }) {
  const timer = useTimer();
  const wake = useSettings().wake;
  const [energy, setEnergy] = useState<Energy | null>(null);
  const [availableMin, setAvailableMin] = useState<number | null>(null);
  const [skip, setSkip] = useState<string[]>([]);
  const [tuning, setTuning] = useState(false);
  const res = useNextSteps(nowMs, { energy, availableMin, skip });
  const step = res.top;

  // Skipped everything → start over.
  useEffect(() => {
    if (!res.top && skip.length) setSkip([]);
  }, [res.top, skip.length]);

  const next = () => {
    if (step) setSkip((s) => [...s, step.id]);
    native.haptic("tick");
  };

  return (
    <>
      <div className="flex flex-wrap gap-2" aria-label="Je situatie">
        <Chip icon="clock" onClick={() => setTuning(true)}>
          {availableMin !== null ? `${durationLabel(availableMin)} beschikbaar` : res.context.night ? `Nacht · wekker ${wake}` : freeLabel(res.context.freeMin)}
        </Chip>
        <Chip icon="lightning" onClick={() => setTuning(true)}>
          {ENERGY_LABEL[res.context.energy]}
        </Chip>
      </div>

      {timer ? <RunningTimer nowMs={nowMs} /> : <SuggestionCard step={step} onNext={next} onTune={() => setTuning(true)} hasAlternatives={res.alternatives.length > 0} />}
      {!timer ? <JustFinished nowMs={nowMs} /> : null}

      <Sheet open={tuning} onClose={() => setTuning(false)} title="Andere tijd of energie?">
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <span className="label">Hoeveel tijd heb je?</span>
            <div className="flex flex-wrap gap-2">
              <Chip active={availableMin === null} onClick={() => setAvailableMin(null)}>
                Tot mijn volgende afspraak
              </Chip>
              {TIME_CHOICES.map((m) => (
                <Chip key={m} active={availableMin === m} onClick={() => setAvailableMin(m)}>
                  {durationLabel(m)}
                </Chip>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <span className="label">Hoeveel energie heb je?</span>
            <Segmented
              label="Energie"
              value={energy ?? "auto"}
              onChange={(v) => setEnergy(v === "auto" ? null : (v as Energy))}
              options={[
                { value: "auto", label: "Automatisch" },
                { value: "low", label: "Weinig" },
                { value: "medium", label: "Normaal" },
                { value: "high", label: "Veel" },
              ]}
            />
          </div>
          <Button
            variant="primary"
            block
            onClick={() => {
              setSkip([]);
              setTuning(false);
            }}
          >
            Toon suggestie
          </Button>
        </div>
      </Sheet>
    </>
  );
}

function stepMeta(step: NextStep, lists: Record<string, { name: string; deletedAt: string | null }>, tasks: Record<string, { listId: string | null }>): string {
  const parts: string[] = [];
  if (step.minutes) parts.push(durationLabel(step.minutes));
  const listId = step.taskId ? tasks[step.taskId]?.listId : null;
  const list = listId ? lists[listId] : null;
  if (list && !list.deletedAt) parts.push(list.name);
  return parts.join(" · ");
}

function SuggestionCard({ step, onNext, onTune, hasAlternatives }: { step: NextStep | null; onNext: () => void; onTune: () => void; hasAlternatives: boolean }) {
  const db = useDb();
  const settings = useSettings();
  if (!step) {
    return (
      <section className="card" aria-label="Wat nu?">
        <h2 className="label">
          <Icon name="sparkle" size={16} className="text-accent" />
          Wat nu?
        </h2>
        <p className="m-0 mt-3 text-lg font-semibold">Niets dringends</p>
        <p className="m-0 mt-1 text-text2">Je hebt alles bij. Neem even pauze, of kijk vooruit.</p>
      </section>
    );
  }
  const meta = stepMeta(step, db.lists, db.tasks);
  const start = () => {
    native.haptic("success");
    actions.startTimer({ label: step.title, minutes: step.minutes ?? settings.focusMinutes, taskId: step.taskId, occurrenceKey: step.occurrenceKey, icon: step.icon });
  };

  let primary: { label: string; icon: string; run: () => void } | null = null;
  if (step.kind === "prep" && step.occurrenceKey && step.stepId) {
    const key = step.occurrenceKey;
    const id = step.stepId;
    primary = { label: "Gedaan", icon: "check", run: () => { native.haptic("success"); actions.togglePrep(key, id); } };
  } else if (step.kind === "plan-day") {
    primary = { label: "Plan mijn dag", icon: "sparkle", run: () => actions.proposePlan() };
  } else if (step.kind === "free") {
    primary = { label: "Bekijk Binnenkort", icon: "calendar-dots", run: () => navigate("/taken/binnenkort") };
  } else if (step.minutes) {
    primary = { label: "Start", icon: "play", run: start };
  }

  return (
    <section className="card relative overflow-hidden" aria-label="Wat nu?" style={{ paddingTop: 20, paddingBottom: 20 }}>
      <h2 className="label">
        <Icon name="sparkle" size={16} className="text-accent" />
        Wat nu?
      </h2>
      <div className="flex items-start gap-3 mt-3">
        <span className="grid place-items-center w-11 h-11 rounded-2xl bg-surface2 flex-none" style={step.color ? { color: step.color } : { color: "var(--accent)" }}>
          <Icon name={step.icon} size={24} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="m-0 display text-xl font-semibold leading-snug">{step.title}</p>
          {meta ? <p className="m-0 mt-0.5 text-sm text-text2 tnum">{meta}</p> : null}
        </div>
      </div>
      {step.reason ? <p className="m-0 mt-3 text-text2">{step.reason}</p> : null}
      <div className="flex flex-wrap items-center gap-2 mt-4">
        {primary ? (
          <Button variant="primary" icon={primary.icon} onClick={primary.run}>
            {primary.label}
          </Button>
        ) : null}
        {hasAlternatives ? (
          <Button variant="secondary" icon="skip-forward" onClick={onNext}>
            Volgende
          </Button>
        ) : null}
      </div>
      <button type="button" className="mt-3 bg-transparent border-0 p-0 text-sm text-text2 underline underline-offset-4 decoration-line min-h-11" onClick={onTune}>
        Andere tijd of energie?
      </button>
    </section>
  );
}

function RunningTimer({ nowMs }: { nowMs: number }) {
  const timer = useTimer();
  const settings = useSettings();
  const [perm, setPerm] = useState<string>("default");
  useEffect(() => {
    if (typeof Notification !== "undefined") setPerm(Notification.permission);
  }, []);
  if (!timer) return null;
  const running = timer.status === "running";
  const left = timerRemainingMs(timer, nowMs);
  const endsAt = hhmmOf(running ? timer.endsMs : nowMs + left);
  const hint = isNative()
    ? settings.notify.enabled && settings.notify.timer
      ? "Loopt ook live in je meldingen"
      : null
    : perm === "granted" && settings.notify.enabled
      ? "Je krijgt een melding als hij klaar is"
      : null;
  return (
    <section className="card" aria-label="Focus-timer">
      <h2 className="label">
        <Icon name="timer" size={16} className="text-accent" />
        {running ? "Focus" : "Gepauzeerd"}
      </h2>
      <p className="m-0 mt-2 font-semibold truncate-2">{timer.label}</p>
      <p className="m-0 mt-1 display tnum font-semibold" style={{ fontSize: "3rem", lineHeight: 1.05 }} aria-live="off">
        {clock(left)}
      </p>
      <ProgressBar value={timerProgress(timer, nowMs)} label="Voortgang" className="mt-3" />
      <p className="m-0 mt-2 text-sm text-text2 tnum">{running ? `Klaar om ${endsAt}` : "Staat stil"}</p>
      <div className="flex flex-wrap gap-2 mt-4">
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
      {hint ? <p className="m-0 mt-3 text-xs text-text3">{hint}</p> : null}
    </section>
  );
}

/** After a focus timer on a task ran out: offer to tick the task off. */
function JustFinished({ nowMs }: { nowMs: number }) {
  const db = useDb();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const recent = useMemo(() => {
    let best: { id: string; taskId: string; endedMs: number } | null = null;
    for (const s of Object.values(db.sessions)) {
      if (s.deletedAt || !s.completed || !s.taskId) continue;
      const ms = Date.parse(s.endedAt);
      if (!best || ms > best.endedMs) best = { id: s.id, taskId: s.taskId, endedMs: ms };
    }
    return best;
  }, [db.sessions]);
  if (!recent || recent.id === dismissed || nowMs - recent.endedMs > 30 * 60_000) return null;
  const task = db.tasks[recent.taskId];
  if (!task || task.deletedAt || task.doneAt) return null;
  return (
    <section className="card flex items-center gap-3" aria-label="Focus klaar" style={{ background: "var(--surface2)" }}>
      <Icon name="check-circle" size={24} className="text-accent" />
      <p className="m-0 flex-1 text-sm">
        Focus klaar. <strong className="font-semibold">{task.title}</strong> afvinken?
      </p>
      <Button size="sm" variant="primary" onClick={() => actions.toggleTask(task.id)}>
        Afvinken
      </Button>
      <IconButton icon="x" label="Niet nu" onClick={() => setDismissed(recent.id)} />
    </section>
  );
}
