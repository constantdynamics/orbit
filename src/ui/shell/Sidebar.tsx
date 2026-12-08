"use client";
import { PALETTES, paletteColors } from "@/domain/palette";
import type { TabId } from "@/domain/types";
import { useApp, useSettings } from "@/store/hooks";
import { Icon } from "@/ui/kit";
import { OrbitMark } from "./OrbitMark";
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

/** Laptop navigation: brand, the tabs as pills with icon bubbles, and a status card (sync, palette). */
export function Sidebar({ tabs, active }: { tabs: TabMeta[]; active: TabId }) {
  const sync = useApp((s) => s.sync);
  const theme = useSettings().theme;
  const { a: c1, b: c2 } = paletteColors(theme);
  const paletteName = theme.palette === "custom" ? "Eigen kleuren" : (PALETTES.find((p) => p.id === theme.palette)?.name ?? "Aurora");
  const current = active === "instellingen" ? "meer" : active;
  const items = [...tabs.filter((t) => t.id !== "meer"), TABS.meer];
  return (
    <aside className="sidebar" aria-label="Zijbalk">
      <div className="brand">
        <OrbitMark size={36} />
        <span className="brand-name">Orbit</span>
      </div>
      <nav aria-label="Hoofdmenu" className="flex flex-col gap-1">
        {items.map((t) => (
          <a key={t.id} className="nav-item" href={routeHref(t.to)} aria-current={t.id === current ? "page" : undefined}>
            <span className="nav-bubble" aria-hidden="true">
              <Icon name={t.icon} size={20} />
            </span>
            {t.label}
          </a>
        ))}
      </nav>
      <div className="side-status">
        <a href={routeHref("/meer/sync")}>
          <Icon
            name={sync.phase === "off" ? "cloud-slash" : sync.phase === "error" ? "warning-circle" : "arrows-clockwise"}
            size={18}
            className={sync.phase === "error" ? "text-danger" : sync.phase === "off" ? "text-text2" : "text-accent"}
          />
          <span className="min-w-0">{syncLabel(sync.phase, sync.lastSyncAt)}</span>
        </a>
        <a href={routeHref("/meer/weergave")}>
          <span className="relative inline-block flex-none w-[28px] h-[20px]" aria-hidden="true">
            <span className="absolute left-0 top-[2px] w-4 h-4 rounded-full" style={{ background: c1 }} />
            <span className="absolute left-[14px] top-0 w-[11px] h-[11px] rounded-full outline-2 outline-surface" style={{ background: c2 }} />
          </span>
          <span className="min-w-0">
            Palet: {paletteName}
            <span className="sr-only">, wijzigen</span>
          </span>
        </a>
      </div>
    </aside>
  );
}
