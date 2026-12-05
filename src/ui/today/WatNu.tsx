"use client";
// "Wat nu?" (SPEC-PLANETARIUM §5.18): the situation chips, the starry hero card with the
// best next step, and the same card while a focus timer runs. The state (energy, time,
// skipped steps) lives in useWatNu so Vandaag can share the suggestion with the day clock.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { durationLabel, hhmmOf } from "@/domain/dates";
import type { NextResult, NextStep } from "@/domain/next";
import type { Energy } from "@/domain/types";
import { isNative, native } from "@/native/bridge";
import { actions } from "@/store/actions";
import { useDb, useSettings, useTimer } from "@/store/hooks";
import { Button, Chip, cx, Icon, IconButton, Planet, ProgressBar, Segmented, Sheet } from "@/ui/kit";
import { navigate } from "@/ui/shell/router";
import { clock, timerProgress, timerRemainingMs } from "@/ui/shell/timer";
import { freeLabel } from "./dayItems";
import { useNextSteps } from "./useToday";

export const ENERGY_LABEL: Record<Energy, string> = { low: "Weinig energie", medium: "Energie normaal", high: "Veel energie" };
const TIME_CHOICES = [15, 30, 45, 60, 90, 120];

export type WatNuState = {
  res: NextResult;
  energy: Energy | null;
  setEnergy: (e: Energy | null) => void;
  availableMin: number | null;
  setAvailableMin: (m: number | null) => void;
  tuning: boolean;
  setTuning: (v: boolean) => void;
  /** Skip the current suggestion ("Volgende"). */
  next: () => void;
  /** Clear the skipped list (after changing time or energy). */
  reset: () => void;
  /** "45 min vrij", "1 uur beschikbaar", "Nacht · wekker 07:00". */
  situation: string;
};

/** Shared "Wat nu?" state: the hero card, the situation chips and the day clock read one result. */
export function useWatNu(nowMs: number): WatNuState {
  const wake = useSettings().wake;
  const [energy, setEnergy] = useState<Energy | null>(null);
  const [availableMin, setAvailableMin] = useState<number | null>(null);
  const [skip, setSkip] = useState<string[]>([]);
  const [tuning, setTuning] = useState(false);
  const res = useNextSteps(nowMs, { energy, availableMin, skip });
  const topId = res.top?.id ?? null;

  // Skipped everything → start over.
  useEffect(() => {
    if (!topId && skip.length) setSkip([]);
  }, [topId, skip.length]);

  const next = useCallback(() => {
    if (topId) setSkip((s) => [...s, topId]);
    native.haptic("tick");
  }, [topId]);
  const reset = useCallback(() => setSkip([]), []);

  const situation =
    availableMin !== null ? `${durationLabel(availableMin)} beschikbaar` : res.context.night ? `Nacht · wekker ${wake}` : freeLabel(res.context.freeMin);
  return { res, energy, setEnergy, availableMin, setAvailableMin, tuning, setTuning, next, reset, situation };
}

/** The two context chips above the dial; both open the "Andere tijd of energie?" sheet. */
export function SituationChips({ w }: { w: WatNuState }) {
  return (
    <div role="group" className="today-chips" aria-label="Je situatie">
      <Chip icon="clock" aria-haspopup="dialog" onClick={() => w.setTuning(true)}>
        {w.situation}
      </Chip>
      <Chip icon="lightning" aria-haspopup="dialog" onClick={() => w.setTuning(true)}>
        {ENERGY_LABEL[w.res.context.energy]}
      </Chip>
    </div>
  );
}

/** The hero card: the best next step, or the running timer (the same card, new content). */
export function WatNuCard({ w, nowMs }: { w: WatNuState; nowMs: number }) {
  const timer = useTimer();
  return (
    <>
      {timer ? (
        <RunningTimer nowMs={nowMs} />
      ) : (
        <SuggestionCard step={w.res.top} onNext={w.next} onTune={() => w.setTuning(true)} hasAlternatives={w.res.alternatives.length > 0} />
      )}
      {!timer ? <JustFinished nowMs={nowMs} /> : null}
    </>
  );
}

/** "Andere tijd of energie?": how much time and energy there is right now. */
export function TuningSheet({ w }: { w: WatNuState }) {
  return (
    <Sheet open={w.tuning} onClose={() => w.setTuning(false)} title="Andere tijd of energie?">
      <div className="flex flex-col gap-5">
        <div role="group" aria-labelledby="tune-time" className="flex flex-col gap-2">
          <span id="tune-time" className="label pl-1.5">
            Hoeveel tijd heb je?
          </span>
          <div className="flex flex-wrap gap-2">
            <Chip className="tnum" active={w.availableMin === null} onClick={() => w.setAvailableMin(null)}>
              Tot mijn volgende afspraak
            </Chip>
            {TIME_CHOICES.map((m) => (
              <Chip key={m} className="tnum" active={w.availableMin === m} onClick={() => w.setAvailableMin(m)}>
                {durationLabel(m)}
              </Chip>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className="label pl-1.5">Hoeveel energie heb je?</span>
          <Segmented
            label="Energie"
            className="seg-fit"
            value={w.energy ?? "auto"}
            onChange={(v) => w.setEnergy(v === "auto" ? null : (v as Energy))}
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
            w.reset();
            w.setTuning(false);
          }}
        >
          Toon suggestie
        </Button>
      </div>
    </Sheet>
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

function HeroHead({ icon, children }: { icon: string; children: ReactNode }) {
  return (
    <div className="wn-head">
      <h2 className="wn-label">
        <Icon name={icon} size={20} className="text-accent" />
        {children}
      </h2>
    </div>
  );
}

function SuggestionCard({ step, onNext, onTune, hasAlternatives }: { step: NextStep | null; onNext: () => void; onTune: () => void; hasAlternatives: boolean }) {
  const db = useDb();
  const settings = useSettings();
  if (!step) {
    return (
      <section className="card starry wn-card" aria-label="Wat nu?">
        <HeroHead icon="sparkle">Wat nu?</HeroHead>
        <div className="wn-titles">
          <p className="wn-title">Niets dringends</p>
        </div>
        <p className="wn-reason">Je hebt alles bij. Neem even pauze, of kijk vooruit.</p>
        <button type="button" className="btn btn-ghost wn-tune" aria-haspopup="dialog" onClick={onTune}>
          Andere tijd of energie?
        </button>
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
    primary = {
      label: "Gedaan",
      icon: "check",
      run: () => {
        native.haptic("success");
        actions.togglePrep(key, id);
      },
    };
  } else if (step.kind === "plan-day") {
    primary = { label: "Plan mijn dag", icon: "sparkle", run: () => actions.proposePlan() };
  } else if (step.kind === "free") {
    primary = { label: "Bekijk Binnenkort", icon: "calendar-dots", run: () => navigate("/taken/binnenkort") };
  } else if (step.minutes) {
    primary = { label: "Start", icon: "play", run: start };
  }

  return (
    <section className="card starry wn-card" aria-label="Wat nu?">
      <HeroHead icon="sparkle">Wat nu?</HeroHead>
      <div className="wn-titles">
        <p className="wn-title">{step.title}</p>
        {meta ? (
          <p className="wn-meta tnum">
            <Planet color={step.color} size={12} />
            {meta}
          </p>
        ) : null}
      </div>
      {step.reason ? <p className="wn-reason">{step.reason}</p> : null}
      {primary || hasAlternatives ? (
        <div className="wn-actions">
          {primary ? (
            <Button variant="primary" icon={primary.icon} onClick={primary.run} className="wn-primary">
              {primary.label}
            </Button>
          ) : null}
          {hasAlternatives ? (
            <Button variant="secondary" icon="skip-forward" onClick={onNext} className="wn-secondary">
              Volgende
            </Button>
          ) : null}
        </div>
      ) : null}
      <button type="button" className="btn btn-ghost wn-tune" aria-haspopup="dialog" onClick={onTune}>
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
  const progress = timerProgress(timer, nowMs);
  // Only promise what really happens: Android shows the timer live in its notification;
  // the web sends one notification at the end when that is allowed.
  const hint = isNative()
    ? settings.notify.enabled && settings.notify.timer
      ? "Loopt ook live in je meldingen"
      : null
    : perm === "granted" && settings.notify.enabled
      ? "Je krijgt een melding als hij klaar is"
      : null;
  return (
    <section className="card starry wn-card" aria-label="Focus-timer">
      <HeroHead icon="timer">{running ? "Focus loopt" : "Gepauzeerd"}</HeroHead>
      <p className="wn-running-title truncate-2">Focus · {timer.label}</p>
      <p className="wn-clock tnum" aria-live="off">
        {clock(left)}
      </p>
      <div className="flex flex-col gap-2">
        <ProgressBar value={progress} label="Voortgang" />
        <p className="wn-progress-row tnum">
          <span>{running ? `Klaar om ${endsAt}` : "Staat stil"}</span>
          <span>{Math.round(Math.max(0, Math.min(1, progress)) * 100)}%</span>
        </p>
      </div>
      <div className="wn-actions wn-actions-even">
        {running ? (
          <Button variant="primary" icon="pause" onClick={() => actions.pauseTimer()}>
            Pauze
          </Button>
        ) : (
          <Button variant="primary" icon="play" onClick={() => actions.resumeTimer()}>
            Doorgaan
          </Button>
        )}
        <Button variant="secondary" icon="stop" onClick={() => actions.stopTimer(false)}>
          Stop
        </Button>
      </div>
      <div className={cx("wn-actions wn-actions-even", !timer.taskId && "wn-actions-single")}>
        <Button variant="tonal" size="sm" icon="plus" onClick={() => actions.extendTimer(5)}>
          5 min
        </Button>
        {timer.taskId ? (
          <Button variant="tonal" size="sm" icon="check" onClick={() => actions.stopTimer(true, { completeTask: true })}>
            Klaar
          </Button>
        ) : null}
      </div>
      {hint ? (
        <p className="wn-hint">
          <Icon name="notification" size={16} className="text-text2" />
          {hint}
        </p>
      ) : null}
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
    <section className="card today-finished" aria-label="Focus klaar">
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
