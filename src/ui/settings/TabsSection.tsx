"use client";
import type { TabId } from "@/domain/types";
import { actions } from "@/store/actions";
import { useSettings } from "@/store/hooks";
import { Icon, IconButton, SectionHeader, Switch } from "@/ui/kit";
import { MAX_TABS, SELECTABLE_TABS, TABS } from "@/ui/shell/tabs";

export function TabsSection() {
  const settings = useSettings();
  const on = settings.tabs.filter((t) => SELECTABLE_TABS.includes(t)).slice(0, MAX_TABS);
  const off = SELECTABLE_TABS.filter((t) => !on.includes(t));
  const full = on.length >= MAX_TABS;

  const move = (t: TabId, d: -1 | 1) => {
    const i = on.indexOf(t);
    const j = i + d;
    if (j < 0 || j >= on.length) return;
    const next = [...on];
    [next[i], next[j]] = [next[j], next[i]];
    actions.setTabs(next);
  };
  const toggle = (t: TabId, v: boolean) => {
    if (v) actions.setTabs([...on, t]);
    else if (on.length > 1) actions.setTabs(on.filter((x) => x !== t));
  };

  return (
    <section aria-labelledby="tabbladen" id="sectie-tabbladen" className="card flex flex-col gap-1">
      <SectionHeader id="tabbladen" icon="squares-four" title="Tabbladen" className="mb-1" />
      <p className="m-0 mb-2 text-sm text-text2">Kies wat onderin staat (maximaal {MAX_TABS}, plus Meer). Het eerste tabblad opent bij het starten.</p>
      <ul className="m-0 p-0 list-none divide">
        {on.map((t, i) => (
          <li key={t} className="flex items-center gap-2 min-h-14">
            <Icon name={TABS[t].icon} size={22} className="text-accent" />
            <span className="flex-1 font-medium">{TABS[t].label}</span>
            <IconButton icon="caret-up" label={`${TABS[t].label} omhoog`} disabled={i === 0} onClick={() => move(t, -1)} />
            <IconButton icon="caret-down" label={`${TABS[t].label} omlaag`} disabled={i === on.length - 1} onClick={() => move(t, 1)} />
            <Switch checked label={TABS[t].label} disabled={on.length <= 1} onChange={(v) => toggle(t, v)} />
          </li>
        ))}
        {off.map((t) => (
          <li key={t} className="flex items-center gap-2 min-h-14">
            <Icon name={TABS[t].icon} size={22} className="text-text3" />
            <span className="flex-1 text-text2">{TABS[t].label}</span>
            <Switch checked={false} label={TABS[t].label} disabled={full} onChange={(v) => toggle(t, v)} />
          </li>
        ))}
        <li className="flex items-center gap-2 min-h-14">
          <Icon name={TABS.meer.icon} size={22} className="text-text3" />
          <span className="flex-1 text-text2">
            Meer <span className="text-xs text-text3">· altijd aan</span>
          </span>
          <Switch checked label="Meer" disabled onChange={() => {}} />
        </li>
      </ul>
      {full ? <p className="m-0 mt-1 text-xs text-text3">Zet eerst een tabblad uit om een ander aan te zetten.</p> : null}
    </section>
  );
}
