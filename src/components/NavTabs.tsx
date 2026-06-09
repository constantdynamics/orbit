"use client";

import { useStore } from "@/store/hooks";

export type TabId =
  | "nu" | "week" | "planning" | "taken" | "gewoontes" | "timer" | "inzichten" | "gamification" | "instellingen";

export type TabDef = { id: TabId; label: string; icon: string; lockedVisible?: boolean };

export const ALL_TABS: TabDef[] = [
  { id: "nu", label: "Nu", icon: "🧭" },
  { id: "week", label: "Week", icon: "📆" },
  { id: "planning", label: "Planning", icon: "📅" },
  { id: "taken", label: "Taken", icon: "✅" },
  { id: "gewoontes", label: "Gewoontes", icon: "🔥" },
  { id: "timer", label: "Timer", icon: "⏱️" },
  { id: "inzichten", label: "Inzichten", icon: "📊" },
  { id: "gamification", label: "Spel", icon: "🎮" },
  { id: "instellingen", label: "Meer", icon: "⚙️", lockedVisible: true },
];

// "Meer" (settings) is always shown so the toggles stay reachable.
export function visibleTabs(hidden: string[]): TabId[] {
  return ALL_TABS.filter((t) => t.lockedVisible || !hidden.includes(t.id)).map((t) => t.id);
}

export default function NavTabs({ active, onChange }: { active: TabId; onChange: (t: TabId) => void }) {
  const hidden = useStore((s) => s.settings.hiddenTabs) ?? [];
  const tabs = ALL_TABS.filter((t) => t.lockedVisible || !hidden.includes(t.id));
  return (
    <nav className="nav">
      {tabs.map((t) => (
        <button
          key={t.id}
          className={`navItem${active === t.id ? " active" : ""}`}
          onClick={() => onChange(t.id)}
          aria-label={t.label}
        >
          <span className="ico">{t.icon}</span>
          <span>{t.label}</span>
        </button>
      ))}
    </nav>
  );
}
