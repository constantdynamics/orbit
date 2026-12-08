"use client";
// Settings for the Orbit 2.2 additions: Weekdoelen, Aftellen and Notities (Opruimen met Claude).
import { useId } from "react";
import { minutesLabel } from "@/domain/countdown";
import { normalizeCountdownPrefs, normalizeGoalPrefs } from "@/domain/seed";
import type { CountdownPrefs, GoalPrefs } from "@/domain/types";
import { actions } from "@/store/actions";
import { useApp, useSettings } from "@/store/hooks";
import { Icon, SwitchRow } from "@/ui/kit";

const PERCENTS = Array.from({ length: 21 }, (_, i) => i * 5);
const WINDOWS = [15, 30, 60, 120, 180, 240];
const LEADS = [5, 10, 15, 30, 60];

function SelectRow<T extends number>({ icon, title, desc, value, options, label, onChange, disabled }: { icon: string; title: string; desc?: string; value: T; options: { value: T; label: string }[]; label: string; onChange: (v: T) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="row">
      <span className="bubble text-accent" aria-hidden="true">
        <Icon name={icon} size={18} />
      </span>
      <label htmlFor={id} className="flex-1 min-w-0">
        <span className="block font-medium">{title}</span>
        {desc ? <span className="block text-sm text-text2">{desc}</span> : null}
      </label>
      <select id={id} className="input settings-select" value={value} aria-label={label} disabled={disabled} onChange={(e) => onChange(Number(e.target.value) as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Use the value itself as an option too, so a synced value off the list still shows. */
const withValue = (list: number[], v: number) => [...new Set([...list, v])].sort((a, b) => a - b);

export function GoalsSection() {
  const g = useSettings().goals;
  const set = (patch: Partial<GoalPrefs>) => actions.updateSettings({ goals: normalizeGoalPrefs({ ...g, ...patch }) });
  const pct = (v: number) => withValue(PERCENTS, v).map((n) => ({ value: n, label: `${n}%` }));
  return (
    <section aria-labelledby="weekdoelen" id="sectie-weekdoelen" className="card meer-card meer-list-card">
      <h2 id="weekdoelen" className="card-title">
        <Icon name="target" size={22} />
        Weekdoelen
      </h2>
      <div className="divide">
        <SelectRow icon="piggy-bank" title="Minimum voor de spaarpot" desc="Onder deze score gaan er geen punten in je spaarpot" label="Minimum" value={g.minimum} options={pct(g.minimum)} onChange={(minimum) => set({ minimum })} />
        <SelectRow icon="trophy" title="Brons" desc="Vanaf deze score" label="Brons vanaf" value={g.brons} options={pct(g.brons)} onChange={(brons) => set({ brons, zilver: Math.max(brons, g.zilver), goud: Math.max(brons, g.goud) })} />
        <SelectRow icon="trophy" title="Zilver" label="Zilver vanaf" value={g.zilver} options={pct(g.zilver)} onChange={(zilver) => set({ zilver, brons: Math.min(g.brons, zilver), goud: Math.max(zilver, g.goud) })} />
        <SelectRow icon="trophy" title="Goud" label="Goud vanaf" value={g.goud} options={pct(g.goud)} onChange={(goud) => set({ goud, zilver: Math.min(g.zilver, goud), brons: Math.min(g.brons, goud) })} />
      </div>
      <p className="m-0 pt-1 font-body text-sm leading-normal text-text2">Een week sluit zondagnacht af. Een afgesloten week verandert niet meer, ook niet als je deze instellingen later aanpast.</p>
    </section>
  );
}

export function CountdownSection() {
  const c = useSettings().countdown;
  const enabled = useSettings().notify.enabled;
  const set = (patch: Partial<CountdownPrefs>) => actions.updateSettings({ countdown: normalizeCountdownPrefs({ ...c, ...patch }) });
  const mins = (list: number[], v: number) => withValue(list, v).map((n) => ({ value: n, label: minutesLabel(n) }));
  return (
    <section aria-labelledby="aftellen" id="sectie-aftellen" className="card meer-card meer-list-card">
      <h2 id="aftellen" className="card-title">
        <Icon name="clock-countdown" size={22} />
        Aftellen
      </h2>
      <div className="divide">
        <SwitchRow icon="clock-countdown" title="‘Begint over …’ tonen" desc="Bij taken met een tijd en afspraken van vandaag" checked={c.show} onChange={(show) => set({ show })} />
        <SelectRow icon="hourglass-medium" title="Begin met aftellen" desc="Zo lang voor de start" label="Begin met aftellen" value={c.windowMin} options={mins(WINDOWS, c.windowMin)} disabled={!c.show} onChange={(windowMin) => set({ windowMin })} />
        <SwitchRow
          icon="bell-ringing"
          title="Melding vlak voor de start"
          desc={enabled ? "Voor taken met een tijd en afspraken met ‘melding bij de start’" : "Zet eerst Herinneringen aan bij Meldingen"}
          checked={c.notify}
          onChange={(notify) => set({ notify })}
        />
        <SelectRow icon="alarm" title="Hoe lang van tevoren" label="Melding van tevoren" value={c.leadMin} options={mins(LEADS, c.leadMin)} disabled={!c.notify} onChange={(leadMin) => set({ leadMin })} />
      </div>
    </section>
  );
}

export function NotesSection() {
  const n = useSettings().notes;
  const paired = useApp((s) => s.sync.paired);
  return (
    <section aria-labelledby="notities-instellingen" id="sectie-notities" className="card meer-card meer-list-card">
      <h2 id="notities-instellingen" className="card-title">
        <Icon name="note" size={22} />
        Notities
      </h2>
      <div className="divide">
        <SwitchRow
          icon="sparkle"
          title="Opruimen met Claude"
          desc={paired ? "Leestekens en zinnen netjes, en een voorstel: notitie, taak of afspraak" : "Werkt zodra Orbit gekoppeld is"}
          checked={n.tidy}
          onChange={(tidy) => actions.updateSettings({ notes: { ...n, tidy } })}
        />
      </div>
      <p className="m-0 pt-1 font-body text-sm leading-normal text-text2">
        Alleen als je op Opruimen tikt, gaat de tekst van die ene notitie via de Orbit-server naar Claude (Anthropic). De Orbit-server bewaart hem niet. Je notities zelf worden versleuteld gesynchroniseerd.
      </p>
    </section>
  );
}
