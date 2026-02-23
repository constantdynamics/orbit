"use client";

import type { TabId } from "@/app/page";
import styles from "./NavTabs.module.css";

const tabs: { id: TabId; label: string }[] = [
  { id: "planning", label: "Planning" },
  { id: "chat", label: "Chat" },
  { id: "tasks", label: "Taken" },
  { id: "habits", label: "Gewoontes" },
  { id: "timer", label: "Timer" },
  { id: "insights", label: "Inzichten" },
  { id: "gamification", label: "Spel" },
  { id: "settings", label: "Thema" },
];

type Props = {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
};

export default function NavTabs({ activeTab, onTabChange }: Props) {
  return (
    <div className={styles.navTabs}>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          className={`${styles.navTab} ${activeTab === tab.id ? styles.active : ""}`}
          onClick={() => onTabChange(tab.id)}
        >
          {tab.label}
        </div>
      ))}
    </div>
  );
}
