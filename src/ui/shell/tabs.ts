import type { TabId } from "@/domain/types";
import type { IconId } from "@/ui/icons/names";

export type TabMeta = { id: TabId; label: string; icon: IconId; to: string; selectable: boolean };

export const TABS: Record<TabId, TabMeta> = {
  vandaag: { id: "vandaag", label: "Vandaag", icon: "sun-horizon", to: "/vandaag", selectable: true },
  week: { id: "week", label: "Week", icon: "calendar-blank", to: "/week", selectable: true },
  planning: { id: "planning", label: "Planning", icon: "clipboard-text", to: "/planning", selectable: true },
  taken: { id: "taken", label: "Taken", icon: "list-checks", to: "/taken", selectable: true },
  focus: { id: "focus", label: "Focus", icon: "timer", to: "/focus", selectable: true },
  lijsten: { id: "lijsten", label: "Boodschappen", icon: "shopping-cart", to: "/lijsten", selectable: true },
  notities: { id: "notities", label: "Notities", icon: "note", to: "/notities", selectable: true },
  doelen: { id: "doelen", label: "Weekdoelen", icon: "target", to: "/doelen", selectable: true },
  instellingen: { id: "instellingen", label: "Instellingen", icon: "gear-six", to: "/meer", selectable: false },
  meer: { id: "meer", label: "Meer", icon: "dots-three-circle", to: "/meer", selectable: false },
};

/** Order offered in "Tabbladen" (Meer is always last and always on). */
export const SELECTABLE_TABS: TabId[] = ["vandaag", "week", "planning", "taken", "focus", "lijsten", "notities", "doelen"];
export const MAX_TABS = 4;

export function visibleTabs(tabs: TabId[]): TabMeta[] {
  const chosen = tabs.filter((t, i) => TABS[t]?.selectable && tabs.indexOf(t) === i).slice(0, MAX_TABS);
  return [...chosen.map((t) => TABS[t]), TABS.meer];
}

/** Companion panels shown beside the main one on wide screens. */
export function companions(current: TabId, side: TabId | "auto", columns: 1 | 2 | 3): TabId[] {
  if (columns === 1) return [];
  if (current === "week" || current === "meer" || current === "instellingen" || current === "focus") return [];
  if (side !== "auto") return side === current ? [] : [side];
  const auto: Partial<Record<TabId, TabId[]>> = {
    vandaag: ["taken", "week"],
    taken: ["vandaag", "week"],
    planning: ["vandaag", "taken"],
    lijsten: ["vandaag", "taken"],
    notities: ["vandaag", "taken"],
    doelen: ["vandaag", "taken"],
  };
  return (auto[current] ?? []).slice(0, columns - 1);
}
