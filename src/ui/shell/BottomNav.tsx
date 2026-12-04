"use client";
import type { TabId } from "@/domain/types";
import { Icon } from "@/ui/kit";
import { routeHref } from "./router";
import type { TabMeta } from "./tabs";

/** Floating pill nav (phone). Each item: a 36px icon bubble (accent when active) over a visible label. */
export function BottomNav({ tabs, active }: { tabs: TabMeta[]; active: TabId }) {
  const current = active === "instellingen" ? "meer" : active;
  return (
    <nav className="bottom-nav" aria-label="Hoofdmenu">
      {tabs.map((t) => (
        <a key={t.id} href={routeHref(t.to)} aria-current={t.id === current ? "page" : undefined}>
          <span className="nav-bubble" aria-hidden="true">
            <Icon name={t.icon} size={20} />
          </span>
          <span>{t.label}</span>
        </a>
      ))}
    </nav>
  );
}
