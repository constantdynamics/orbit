"use client";
import { useEffect } from "react";
import { VERSION_LABEL } from "@/lib/version";
import { useApp, useSettings } from "@/store/hooks";
import { Icon } from "@/ui/kit";
import { DataSection } from "@/ui/settings/DataSection";
import { NotifySection } from "@/ui/settings/NotifySection";
import { SyncSection } from "@/ui/settings/SyncSection";
import { TabsSection } from "@/ui/settings/TabsSection";
import { ThemeSection } from "@/ui/settings/ThemeSection";
import { Panel } from "@/ui/shell/Panel";
import { routeHref } from "@/ui/shell/router";
import { SELECTABLE_TABS, TABS } from "@/ui/shell/tabs";

/** `#/meer/<section>` scrolls to that card. */
const SECTION_IDS: Record<string, string> = {
  sync: "sectie-sync",
  koppel: "sectie-sync",
  weergave: "sectie-weergave",
  tabbladen: "sectie-tabbladen",
  meldingen: "sectie-meldingen",
  gegevens: "sectie-gegevens",
};

export function Meer({ section, query }: { section: string | null; query: URLSearchParams | null }) {
  const tabs = useSettings().tabs;
  const paired = useApp((s) => s.sync.phase !== "off");
  const s = query?.get("s");
  const k = query?.get("k");
  const pair = section === "koppel" && s && k ? { s, k } : null;
  const elsewhere = SELECTABLE_TABS.filter((t) => !tabs.includes(t));

  useEffect(() => {
    const id = section ? SECTION_IDS[section] : null;
    if (!id) return;
    const t = setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: "start", behavior: "smooth" }), 60);
    return () => clearTimeout(t);
  }, [section]);

  return (
    <Panel title="Meer">
      {elsewhere.length ? (
        <nav aria-label="Snel naar" className="card flex flex-col gap-1">
          <p className="label m-0 mb-1">
            <Icon name="arrow-right" size={16} />
            Snel naar
          </p>
          <div className="flex flex-wrap gap-2">
            {elsewhere.map((t) => (
              <a key={t} href={routeHref(TABS[t].to)} className="chip no-underline">
                <Icon name={TABS[t].icon} size={16} />
                {TABS[t].label}
              </a>
            ))}
          </div>
        </nav>
      ) : null}
      <SyncSection pair={pair} />
      <ThemeSection />
      <TabsSection />
      <NotifySection />
      <DataSection />
      <footer className="flex flex-col items-center gap-1 py-6 text-center text-text3 text-xs">
        <span className="flex items-center gap-2 text-text2 text-sm font-semibold">
          <Icon name="planet" size={18} className="text-accent" />
          Orbit
        </span>
        <span>{paired ? "Bewaard op dit apparaat en gesynchroniseerd met je andere apparaten" : "Alles staat lokaal op dit apparaat"}</span>
        <span className="tnum" data-testid="version">
          {VERSION_LABEL}
        </span>
      </footer>
    </Panel>
  );
}
