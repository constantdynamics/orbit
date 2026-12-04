"use client";
import { paletteColors } from "@/domain/palette";
import type { TabId } from "@/domain/types";
import { useApp, useSettings } from "@/store/hooks";
import { Icon } from "@/ui/kit";
import { routeHref } from "./router";
import { TABS, type TabMeta } from "./tabs";

export function syncLabel(phase: string, lastSyncAt: number | null): string {
  switch (phase) {
    case "off":
      return "Niet gekoppeld";
    case "syncing":
      return "Synchroniseren…";
    case "offline":
      return "Offline · wijzigingen wachten";
    case "error":
      return "Synchroniseren mislukt";
    default:
      return lastSyncAt ? "Gesynchroniseerd" : "Gekoppeld";
  }
}

export function Sidebar({ tabs, active }: { tabs: TabMeta[]; active: TabId }) {
  const sync = useApp((s) => s.sync);
  const theme = useSettings().theme;
  const { a: c1, b: c2 } = paletteColors(theme);
  const current = active === "instellingen" ? "meer" : active;
  const items = tabs.filter((t) => t.id !== "meer");
  return (
    <aside className="sidebar" aria-label="Zijbalk">
      <div className="flex items-center gap-2.5 px-3 mb-6">
        <span className="grid place-items-center w-9 h-9 rounded-xl bg-surface2 text-accent">
          <Icon name="planet" size={22} />
        </span>
        <span className="display text-xl font-semibold tracking-tight">Orbit</span>
      </div>
      <nav aria-label="Hoofdmenu" className="flex flex-col gap-1">
        {items.map((t) => (
          <a key={t.id} className="nav-item" href={routeHref(t.to)} aria-current={t.id === current ? "page" : undefined}>
            <Icon name={t.icon} size={22} />
            {t.label}
          </a>
        ))}
        <a className="nav-item" href={routeHref(TABS.meer.to)} aria-current={current === "meer" ? "page" : undefined}>
          <Icon name={TABS.meer.icon} size={22} />
          {TABS.meer.label}
        </a>
      </nav>
      <div className="mt-auto flex flex-col gap-3 px-3 text-sm text-text2">
        <a href={routeHref("/meer/sync")} className="flex items-center gap-2 no-underline text-text2 min-h-11">
          <Icon name={sync.phase === "off" ? "cloud-slash" : sync.phase === "error" ? "warning-circle" : "arrows-clockwise"} size={18} />
          <span>{syncLabel(sync.phase, sync.lastSyncAt)}</span>
        </a>
        <a href={routeHref("/meer/weergave")} className="flex items-center gap-2 no-underline text-text2 min-h-11" aria-label="Palet wijzigen">
          <span className="inline-flex" aria-hidden="true">
            <span className="w-4 h-4 rounded-full border border-line" style={{ background: c1 }} />
            <span className="w-4 h-4 rounded-full -ml-1.5 border border-line" style={{ background: c2 }} />
          </span>
          <span>Palet</span>
        </a>
      </div>
    </aside>
  );
}
