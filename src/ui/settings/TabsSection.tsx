"use client";
import type { TabId } from "@/domain/types";
import { actions } from "@/store/actions";
import { useSettings } from "@/store/hooks";
import { Icon, IconButton, Switch } from "@/ui/kit";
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
    <section aria-labelledby="tabbladen" id="sectie-tabbladen" className="card meer-card meer-list-card">
      <h2 id="tabbladen" className="card-title">
        <Icon name="squares-four" size={22} />
        Tabbladen
      </h2>
      <p className="m-0 mb-1 font-body text-sm leading-normal text-text2">Kies wat onderin staat (maximaal {MAX_TABS}, plus Meer). Het eerste tabblad opent bij het starten.</p>
      <ul className="m-0 p-0 list-none">
        {on.map((t, i) => (
          <li key={t} className="tab-row">
            <span className="bubble text-accent" aria-hidden="true">
              <Icon name={TABS[t].icon} size={18} />
            </span>
            <span className="flex-1 min-w-0 truncate font-medium">{TABS[t].label}</span>
            <span className="flex">
              <IconButton icon="caret-up" label={`${TABS[t].label} omhoog`} disabled={i === 0} onClick={() => move(t, -1)} />
              <IconButton icon="caret-down" label={`${TABS[t].label} omlaag`} disabled={i === on.length - 1} onClick={() => move(t, 1)} />
            </span>
            <Switch checked label={TABS[t].label} disabled={on.length <= 1} onChange={(v) => toggle(t, v)} />
          </li>
        ))}
        {off.map((t) => (
          <li key={t} className="tab-row">
            <span className="bubble text-text2" aria-hidden="true">
              <Icon name={TABS[t].icon} size={18} />
            </span>
            <span className="flex-1 min-w-0 truncate font-medium text-text2">{TABS[t].label}</span>
            <Switch checked={false} label={TABS[t].label} disabled={full} onChange={(v) => toggle(t, v)} />
          </li>
        ))}
        <li className="tab-row">
          <span className="bubble text-text2" aria-hidden="true">
            <Icon name={TABS.meer.icon} size={18} />
          </span>
          <span className="flex-1 min-w-0 font-medium text-text2">Meer</span>
          <span className="text-[0.8125rem] text-text3">altijd aan</span>
          <Switch checked label="Meer" disabled onChange={() => {}} />
        </li>
      </ul>
      {full ? <p className="m-0 pl-1 text-[0.8125rem] text-text3">Zet eerst een tabblad uit om een ander aan te zetten.</p> : null}
    </section>
  );
}
