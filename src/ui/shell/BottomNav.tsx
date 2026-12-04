"use client";
import type { TabId } from "@/domain/types";
import { Icon } from "@/ui/kit";
import { routeHref } from "./router";
import type { TabMeta } from "./tabs";

export function BottomNav({ tabs, active }: { tabs: TabMeta[]; active: TabId }) {
  const current = active === "instellingen" ? "meer" : active;
  return (
    <nav className="bottom-nav" aria-label="Hoofdmenu">
      {tabs.map((t) => (
        <a key={t.id} href={routeHref(t.to)} aria-current={t.id === current ? "page" : undefined}>
          <Icon name={t.icon} size={24} />
          <span>{t.label}</span>
        </a>
      ))}
    </nav>
  );
}
