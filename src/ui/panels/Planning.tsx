"use client";
import { useMemo, useState } from "react";
import { prepEntries, prepProgress } from "@/domain/agenda";
import { addDays, dateKey, DAY_SHORT, durationLabel, hhmmOf, relativeDay, toMin, weekdayOf } from "@/domain/dates";
import { winddownTimeline } from "@/domain/planner";
import type { Occurrence } from "@/domain/types";
import { native } from "@/native/bridge";
import { actions } from "@/store/actions";
import { useDb, useNow, useSettings, useToday } from "@/store/hooks";
import { occurrencesRange } from "@/store/selectors";
import { MomentEditor } from "@/ui/agenda/MomentEditor";
import { OccurrenceSheet } from "@/ui/agenda/OccurrenceSheet";
import { Button, Card, Check, Field, Icon, IconButton, ProgressBar, SwitchRow } from "@/ui/kit";
import { Panel } from "@/ui/shell/Panel";

function whenLabel(o: Occurrence, today: string): string {
  const rel = relativeDay(o.date, today);
  const day = rel[0].toUpperCase() + rel.slice(1);
  return o.allDay ? `${day} · hele dag` : `${day} ${o.start} · ${durationLabel(Math.round((o.endMs - o.startMs) / 60_000))}`;
}

export function Planning({ companion }: { companion?: boolean }) {
  const db = useDb();
  const today = useToday();
  const nowMs = useNow(60_000).getTime();
  const [editor, setEditor] = useState<{ momentId: string | null } | null>(null);
  const [openOcc, setOpenOcc] = useState<string | null>(null);

  const upcoming = useMemo(() => occurrencesRange(db, today, addDays(today, 7)).filter((o) => o.endMs > nowMs), [db, today, nowMs]);
  const withPrep = upcoming.filter((o) => o.prep.length);
  const withoutPrep = useMemo(() => {
    // One entry per moment (its next occurrence) for blocks without preparation.
    const seen = new Set<string>();
    return upcoming.filter((o) => !o.prep.length && !seen.has(o.momentId) && seen.add(o.momentId));
  }, [upcoming]);

  return (
    <Panel
      companion={companion}
      title="Planning"
      sub="Voorbereiding en herinneringen"
      actions={
        <Button size="sm" variant="primary" icon="plus" onClick={() => setEditor({ momentId: null })}>
          Activiteit
        </Button>
      }
    >
      {withPrep.length === 0 ? (
        <Card className="flex items-start gap-3">
          <Icon name="clipboard-text" size={24} className="text-accent" />
          <div className="flex-1">
            <p className="m-0 font-semibold">Niets voor te bereiden</p>
            <p className="m-0 mt-1 text-sm text-text2">Geef een activiteit voorbereidingsstappen, bijv. ‘Sportkleding klaarleggen’ een uur voor het hardlopen. Orbit herinnert je op tijd.</p>
          </div>
        </Card>
      ) : (
        withPrep.map((o) => <PrepCard key={o.key} occ={o} today={today} nowMs={nowMs} onOpen={() => setOpenOcc(o.key)} onEdit={() => setEditor({ momentId: o.momentId })} />)
      )}

      <SleepCard />

      {withoutPrep.length ? (
        <section aria-labelledby="zonder-prep">
          <h2 id="zonder-prep" className="label mb-1">
            Zonder voorbereiding
          </h2>
          <ul className="m-0 p-0 list-none divide">
            {withoutPrep.slice(0, 12).map((o) => (
              <li key={o.key} className="flex items-center gap-3 min-h-14">
                <Icon name={o.icon ?? "calendar-blank"} size={20} style={{ color: o.color }} />
                <button type="button" className="flex-1 min-w-0 text-left bg-transparent border-0 p-0" onClick={() => setOpenOcc(o.key)}>
                  <span className="block truncate font-medium">{o.title}</span>
                  <span className="block text-xs text-text2 tnum">{whenLabel(o, today)}</span>
                </button>
                <Button size="sm" variant="ghost" icon="plus" onClick={() => setEditor({ momentId: o.momentId })}>
                  Stap
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <MomentEditor open={!!editor} momentId={editor?.momentId ?? null} seed={{ kind: "once" }} onClose={() => setEditor(null)} />
      <OccurrenceSheet occKey={openOcc} onClose={() => setOpenOcc(null)} />
    </Panel>
  );
}

function PrepCard({ occ, today, nowMs, onOpen, onEdit }: { occ: Occurrence; today: string; nowMs: number; onOpen: () => void; onEdit: () => void }) {
  const db = useDb();
  const entries = prepEntries(occ);
  const p = prepProgress(occ);
  const moment = db.moments[occ.momentId];
  const toggleBell = (stepId: string) => {
    if (!moment) return;
    actions.setPrepSteps(moment.id, moment.prep.map((s) => (s.id === stepId ? { ...s, remind: !s.remind } : s)));
  };
  return (
    <Card aria-label={`${occ.title}, ${whenLabel(occ, today)}`}>
      <div className="flex items-start gap-3">
        <span className="grid place-items-center w-11 h-11 rounded-2xl flex-none" style={{ background: `color-mix(in srgb, ${occ.color} 18%, transparent)`, color: occ.color }}>
          <Icon name={occ.icon ?? "calendar-blank"} size={24} />
        </span>
        <button type="button" className="flex-1 min-w-0 text-left bg-transparent border-0 p-0" onClick={onOpen}>
          <span className="block display text-lg font-semibold truncate">{occ.title}</span>
          <span className="block text-sm text-text2 tnum">{whenLabel(occ, today)}</span>
        </button>
        <IconButton icon="pencil-simple" label={`${occ.title} bewerken`} onClick={onEdit} />
      </div>
      <div className="flex items-center gap-3 mt-3">
        <ProgressBar value={p.total ? p.done / p.total : 0} label="Voorbereiding" className="flex-1" />
        <span className="text-xs text-text2 tnum">
          {p.done} van {p.total} klaar
        </span>
      </div>
      <ul className="m-0 mt-2 p-0 list-none">
        {entries.map((e) => {
          const sameDay = dateKey(new Date(e.atMs)) === today;
          const time = sameDay ? hhmmOf(e.atMs) : `${DAY_SHORT[weekdayOf(dateKey(new Date(e.atMs)))]} ${hhmmOf(e.atMs)}`;
          const late = !e.done && e.atMs < nowMs;
          return (
            <li key={e.step.id} className="flex items-center gap-3 min-h-12">
              <Check
                checked={e.done}
                onToggle={() => {
                  if (!e.done) native.haptic("success");
                  actions.togglePrep(occ.key, e.step.id);
                }}
                label={`${e.step.title}: ${e.done ? "niet gedaan" : "gedaan"}`}
              />
              <span className={late ? "w-16 text-sm text-warning tnum" : "w-16 text-sm text-text2 tnum"}>{time}</span>
              <span className={e.done ? "flex-1 min-w-0 line-through text-text3" : "flex-1 min-w-0"}>{e.step.title}</span>
              <IconButton
                icon={e.step.remind ? "bell-ringing" : "bell-slash"}
                label={e.step.remind ? "Herinnering aan" : "Herinnering uit"}
                aria-pressed={e.step.remind}
                className={e.step.remind ? "text-accent" : "text-text3"}
                onClick={() => toggleBell(e.step.id)}
              />
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function SleepCard() {
  const settings = useSettings();
  const today = useToday();
  const wake = toMin(settings.wake);
  let sleep = toMin(settings.sleep);
  if (sleep <= wake) sleep -= 1440;
  const hours = Math.round(((wake + 1440 - sleep) % 1440) / 6) / 10;
  const steps = winddownTimeline(today, settings);
  return (
    <Card aria-label="Slaapplanner">
      <div className="flex items-center gap-3">
        <span className="grid place-items-center w-11 h-11 rounded-2xl bg-surface2 text-accent flex-none">
          <Icon name="bed" size={24} />
        </span>
        <div className="flex-1 min-w-0">
          <h2 className="m-0 display text-lg font-semibold">Slaapplanner</h2>
          <p className="m-0 text-sm text-text2 tnum">
            Wekker {settings.wake} · {String(hours).replace(".", ",")} uur slaap
          </p>
        </div>
      </div>
      <p className="m-0 mt-3 display tnum font-semibold" style={{ fontSize: "2rem" }}>
        Naar bed om {settings.sleep}
      </p>
      <div className="grid grid-cols-2 gap-2 mt-3">
        <Field label="Wekker">
          <input type="time" className="input" value={settings.wake} onChange={(e) => e.target.value && actions.updateSettings({ wake: e.target.value })} />
        </Field>
        <Field label="Naar bed">
          <input type="time" className="input" value={settings.sleep} onChange={(e) => e.target.value && actions.updateSettings({ sleep: e.target.value })} />
        </Field>
      </div>
      <div className="mt-2 divide">
        <SwitchRow icon="moon-stars" title="Afbouwen voor het slapen" desc="Rustig aan in het laatste uur; telt mee in je dagplan." checked={settings.winddown.enabled} onChange={(v) => actions.updateSettings({ winddown: { ...settings.winddown, enabled: v } })} />
        {settings.winddown.enabled ? (
          <SwitchRow icon="bell-ringing" title="Herinneringen" desc="Een seintje bij elke stap." checked={settings.winddown.remind} onChange={(v) => actions.updateSettings({ winddown: { ...settings.winddown, remind: v } })} />
        ) : null}
      </div>
      {settings.winddown.enabled ? (
        <ul className="m-0 mt-2 p-0 list-none">
          {steps.map((s) => (
            <li key={s.step.id} className="flex items-center gap-3 min-h-11">
              <span className="w-12 text-sm text-text2 tnum">{s.time}</span>
              <Icon name={s.step.icon} size={18} className="text-text2" />
              <span>{s.step.title}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-2 divide">
        <SwitchRow
          icon="sun-horizon"
          title={`Dagplan klaarzetten om ${settings.morningPlan.time}`}
          desc="Elke ochtend een voorstel voor je dag, om goed te keuren of te schuiven."
          checked={settings.morningPlan.enabled}
          onChange={(v) => actions.updateSettings({ morningPlan: { ...settings.morningPlan, enabled: v } })}
        />
        {settings.morningPlan.enabled ? (
          <Field label="Tijd van het ochtendplan" className="pt-2">
            <input type="time" className="input" value={settings.morningPlan.time} onChange={(e) => e.target.value && actions.updateSettings({ morningPlan: { ...settings.morningPlan, time: e.target.value } })} />
          </Field>
        ) : null}
      </div>
    </Card>
  );
}
