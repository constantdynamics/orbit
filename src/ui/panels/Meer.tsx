"use client";
import { useEffect } from "react";
import { VERSION_LABEL } from "@/lib/version";
import { useApp, useSettings } from "@/store/hooks";
import { Icon } from "@/ui/kit";
import { DataSection } from "@/ui/settings/DataSection";
import { FreeDaysSection } from "@/ui/settings/FreeDaysSection";
import { NotifySection } from "@/ui/settings/NotifySection";
import { CountdownSection, GoalsSection, NotesSection } from "@/ui/settings/PlusSections";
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
  "vrije-dagen": "sectie-vrije-dagen",
  meldingen: "sectie-meldingen",
  aftellen: "sectie-aftellen",
  weekdoelen: "sectie-weekdoelen",
  notities: "sectie-notities",
  gegevens: "sectie-gegevens",
};

/** `#/koppel` (a pairing link; its code was already taken out of the URL by the router) opens the koppel card. */
export function Meer({ section }: { section: string | null; query?: URLSearchParams | null }) {
  const tabs = useSettings().tabs;
  const paired = useApp((s) => s.sync.paired);
  const elsewhere = SELECTABLE_TABS.filter((t) => !tabs.includes(t));

  useEffect(() => {
    const id = section ? SECTION_IDS[section] : null;
    if (!id) return;
    const t = setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: "start", behavior: scrollBehavior() }), 60);
    return () => clearTimeout(t);
  }, [section]);

  return (
    <Panel title="Meer" className="meer-panel" stackGap="1rem">
      {elsewhere.length ? (
        <nav aria-label="Snel naar" className="card meer-jump">
          <p className="card-title">
            <Icon name="arrow-right" size={22} />
            Snel naar
          </p>
          <div className="flex flex-wrap gap-2">
            {elsewhere.map((t) => (
              <a key={t} href={routeHref(TABS[t].to)} className="chip meer-link">
                <Icon name={TABS[t].icon} size={18} className="text-accent" />
                {TABS[t].label}
              </a>
            ))}
          </div>
        </nav>
      ) : null}
      <SyncSection koppel={section === "koppel"} />
      <ThemeSection />
      <TabsSection />
      <FreeDaysSection />
      <NotifySection />
      <CountdownSection />
      <GoalsSection />
      <NotesSection />
      <DataSection />
      <footer className="meer-footer">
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

/** Smooth scrolling to a section, unless the user asked for reduced motion. */
function scrollBehavior(): ScrollBehavior {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}
