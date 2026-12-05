"use client";
import { useMemo, useState, type CSSProperties } from "react";
import { prepEntries, prepProgress } from "@/domain/agenda";
import { addDays, dateKey, DAY_SHORT, durationLabel, hhmmOf, relativeDay, toMin, weekdayOf } from "@/domain/dates";
import { CATEGORY_COLORS } from "@/domain/palette";
import { winddownTimeline } from "@/domain/planner";
import type { Occurrence } from "@/domain/types";
import { native } from "@/native/bridge";
import { actions } from "@/store/actions";
import { useDb, useNow, useSettings, useToday } from "@/store/hooks";
import { occurrencesRange } from "@/store/selectors";
import { MomentEditor } from "@/ui/agenda/MomentEditor";
import { OccurrenceSheet } from "@/ui/agenda/OccurrenceSheet";
import { Button, Card, Check, cx, Field, Icon, IconButton, Planet, ProgressBar, SwitchRow } from "@/ui/kit";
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
    <Panel companion={companion} title="Planning" sub="Voorbereiding en herinneringen">
      <Button variant="primary" icon="plus" block onClick={() => setEditor({ momentId: null })}>
        Activiteit plannen
      </Button>

      {withPrep.length === 0 ? (
        <Card className="flex items-start gap-3.5">
          <span className="bubble w-12 h-12 text-accent" aria-hidden="true">
            <Icon name="clipboard-text" size={24} />
          </span>
          <div className="flex-1 min-w-0">
            <p className="m-0 text-lg font-semibold leading-tight">Niets voor te bereiden</p>
            <p className="m-0 mt-1.5 font-body text-sm leading-normal text-text2">Geef een activiteit voorbereidingsstappen, bijv. ‘Sportkleding klaarleggen’ een uur voor het hardlopen. Orbit herinnert je op tijd.</p>
          </div>
        </Card>
      ) : (
        withPrep.map((o) => <PrepCard key={o.key} occ={o} today={today} nowMs={nowMs} onOpen={() => setOpenOcc(o.key)} onEdit={() => setEditor({ momentId: o.momentId })} />)
      )}

      <SleepCard />

      {withoutPrep.length ? (
        <section aria-labelledby="zonder-prep" className="flex flex-col gap-2">
          <h2 id="zonder-prep" className="label pl-1.5">
            Zonder voorbereiding
          </h2>
          <ul className="card plan-rest m-0 list-none divide">
            {withoutPrep.slice(0, 12).map((o) => (
              <li key={o.key} className="flex items-center gap-3 min-h-14">
                <Planet color={o.color} size={10} />
                <button type="button" className="flex-1 min-w-0 min-h-11 text-left bg-transparent border-0 p-0" onClick={() => setOpenOcc(o.key)}>
                  <span className="block truncate font-medium">{o.title}</span>
                  <span className="block text-[0.8125rem] text-text2 tnum">{whenLabel(o, today)}</span>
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

/**
 * 48px round tile with a crisp ring in the category colour and a line icon in the accent;
 * a block without icon ("Geen icoon") gets a planet dot in its colour.
 */
function ActivityTile({ icon, color }: { icon: string | null; color: string }) {
  return (
    <span className="plan-tile" style={{ ["--cat" as string]: color } as CSSProperties} aria-hidden="true">
      {icon ? <Icon name={icon} size={24} /> : <Planet color={color} size={12} />}
    </span>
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
    <Card aria-label={`${occ.title}, ${whenLabel(occ, today)}`} className="plan-card">
      <div className="flex items-center gap-3.5">
        <ActivityTile icon={occ.icon} color={occ.color} />
        <button type="button" className="flex-1 min-w-0 min-h-11 text-left bg-transparent border-0 p-0" onClick={onOpen}>
          <span className="block text-xl font-semibold leading-tight truncate">{occ.title}</span>
          <span className="block mt-0.5 text-sm text-text2 tnum">{whenLabel(occ, today)}</span>
        </button>
        <IconButton icon="pencil-simple" label={`${occ.title} bewerken`} onClick={onEdit} />
      </div>
      <div className="flex items-center gap-3 pr-1">
        <ProgressBar value={p.total ? p.done / p.total : 0} label="Voorbereiding" className="plan-progress flex-1" />
        <span className="text-[0.8125rem] font-medium text-text2 tnum">
          {p.done} van {p.total} klaar
        </span>
      </div>
      <ul className="m-0 p-0 list-none">
        {entries.map((e) => {
          const sameDay = dateKey(new Date(e.atMs)) === today;
          const time = sameDay ? hhmmOf(e.atMs) : `${DAY_SHORT[weekdayOf(dateKey(new Date(e.atMs)))]} ${hhmmOf(e.atMs)}`;
          const late = !e.done && e.atMs < nowMs;
          return (
            <li key={e.step.id} className="plan-step">
              <Check
                checked={e.done}
                size={24}
                onToggle={() => {
                  if (!e.done) native.haptic("success");
                  actions.togglePrep(occ.key, e.step.id);
                }}
                label={`${e.step.title}: ${e.done ? "niet gedaan" : "gedaan"}`}
              />
              <span className={cx("plan-step-time tnum", late && "text-warning")}>{time}</span>
              <span className={cx("flex-1 min-w-0 leading-snug", e.done && "line-through text-text3")}>{e.step.title}</span>
              <button
                type="button"
                className="plan-bell"
                aria-pressed={e.step.remind}
                aria-label={e.step.remind ? "Herinnering aan" : "Herinnering uit"}
                title={e.step.remind ? "Herinnering aan" : "Herinnering uit"}
                onClick={() => toggleBell(e.step.id)}
              >
                <Icon name={e.step.remind ? "bell-ringing" : "bell-slash"} size={18} />
              </button>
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
    <Card aria-label="Slaapplanner" className="starry sleep-card" style={{ ["--slaap" as string]: CATEGORY_COLORS.slaap } as CSSProperties}>
      <div className="flex items-center gap-3.5">
        <ActivityTile icon="bed" color={CATEGORY_COLORS.slaap} />
        <div className="flex-1 min-w-0">
          <h2 className="m-0 text-xl font-semibold leading-tight">Slaapplanner</h2>
          <p className="m-0 mt-0.5 text-sm text-text2 tnum">
            Wekker {settings.wake} · {String(hours).replace(".", ",")} uur slaap
          </p>
        </div>
      </div>
      <p className="sleep-headline tnum">Naar bed om {settings.sleep}</p>
      {settings.winddown.enabled ? (
        <ol className="sleep-steps" aria-label="Afbouwen">
          {steps.map((s, i) => (
            <li key={s.step.id} className="sleep-step">
              <span className={cx("sleep-dot", i === steps.length - 1 && "sleep-dot-last")} aria-hidden="true" />
              <span className="sleep-time tnum">{s.time}</span>
              <span className="min-w-0">{s.step.title}</span>
            </li>
          ))}
        </ol>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Wekker">
          <input type="time" className="input" value={settings.wake} onChange={(e) => e.target.value && actions.updateSettings({ wake: e.target.value })} />
        </Field>
        <Field label="Naar bed">
          <input type="time" className="input" value={settings.sleep} onChange={(e) => e.target.value && actions.updateSettings({ sleep: e.target.value })} />
        </Field>
      </div>
      <div className="divide">
        <SwitchRow icon="moon-stars" title="Afbouwen voor het slapen" desc="Rustig aan in het laatste uur; telt mee in je dagplan." checked={settings.winddown.enabled} onChange={(v) => actions.updateSettings({ winddown: { ...settings.winddown, enabled: v } })} />
        {settings.winddown.enabled ? (
          <SwitchRow icon="bell-ringing" title="Herinneringen" desc="Een seintje bij elke stap." checked={settings.winddown.remind} onChange={(v) => actions.updateSettings({ winddown: { ...settings.winddown, remind: v } })} />
        ) : null}
        <SwitchRow
          icon="sun-horizon"
          title={`Dagplan klaarzetten om ${settings.morningPlan.time}`}
          desc="Elke ochtend een voorstel voor je dag, om goed te keuren of te schuiven."
          checked={settings.morningPlan.enabled}
          onChange={(v) => actions.updateSettings({ morningPlan: { ...settings.morningPlan, enabled: v } })}
        />
      </div>
      {settings.morningPlan.enabled ? (
        <Field label="Tijd van het ochtendplan">
          <input type="time" className="input" value={settings.morningPlan.time} onChange={(e) => e.target.value && actions.updateSettings({ morningPlan: { ...settings.morningPlan, time: e.target.value } })} />
        </Field>
      ) : null}
    </Card>
  );
}
