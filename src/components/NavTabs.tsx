"use client";

export type TabId =
  | "nu" | "planning" | "taken" | "gewoontes" | "timer" | "inzichten" | "gamification" | "instellingen";

const TABS: { id: TabId; label: string; icon: string }[] = [
  { id: "nu", label: "Nu", icon: "🧭" },
  { id: "planning", label: "Planning", icon: "📅" },
  { id: "taken", label: "Taken", icon: "✅" },
  { id: "gewoontes", label: "Gewoontes", icon: "🔥" },
  { id: "timer", label: "Timer", icon: "⏱️" },
  { id: "inzichten", label: "Inzichten", icon: "📊" },
  { id: "gamification", label: "Spel", icon: "🎮" },
  { id: "instellingen", label: "Meer", icon: "⚙️" },
];

export default function NavTabs({ active, onChange }: { active: TabId; onChange: (t: TabId) => void }) {
  return (
    <nav className="nav">
      {TABS.map((t) => (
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
