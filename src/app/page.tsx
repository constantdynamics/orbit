"use client";

import { useState } from "react";
import { ReminderScheduler } from "@/lib/ReminderScheduler";
import { ThemeApplier } from "@/lib/ThemeContext";
import { useHydrated, useStore } from "@/store/hooks";
import { StoreProvider } from "@/store/StoreProvider";
import Header from "@/components/Header";
import NavTabs, { type TabId, visibleTabs } from "@/components/NavTabs";
import NuPanel from "@/components/NuPanel";
import WeekPlannerPanel from "@/components/WeekPlannerPanel";
import PlanningPanel from "@/components/PlanningPanel";
import TasksPanel from "@/components/TasksPanel";
import HabitsPanel from "@/components/HabitsPanel";
import TimerPanel, { type PrimedTimer } from "@/components/TimerPanel";
import InsightsPanel from "@/components/InsightsPanel";
import GamificationPanel from "@/components/GamificationPanel";
import SettingsPanel from "@/components/SettingsPanel";

function BootSkeleton() {
  return (
    <div className="panel">
      <div className="skeleton" style={{ height: 120 }} />
      <div className="skeleton" style={{ height: 88 }} />
      <div className="skeleton" style={{ height: 88 }} />
    </div>
  );
}

function Shell() {
  const [tab, setTab] = useState<TabId>("nu");
  const [primed, setPrimed] = useState<PrimedTimer | null>(null);
  const hydrated = useHydrated();
  const hidden = useStore((s) => s.settings.hiddenTabs) ?? [];

  const startTimer = (p: PrimedTimer) => {
    setPrimed(p);
    setTab("timer");
  };

  // If the active tab gets hidden, fall back to the first visible one.
  const visible = visibleTabs(hidden);
  const active: TabId = visible.includes(tab) ? tab : (visible[0] ?? "instellingen");

  return (
    <div className="app">
      <Header />
      <main className="appMain">
        {!hydrated ? (
          <BootSkeleton />
        ) : active === "nu" ? (
          <NuPanel onNavigate={setTab} onStartTimer={startTimer} />
        ) : active === "week" ? (
          <WeekPlannerPanel />
        ) : active === "planning" ? (
          <PlanningPanel />
        ) : active === "taken" ? (
          <TasksPanel />
        ) : active === "gewoontes" ? (
          <HabitsPanel />
        ) : active === "timer" ? (
          <TimerPanel primed={primed} onConsumed={() => setPrimed(null)} />
        ) : active === "inzichten" ? (
          <InsightsPanel />
        ) : active === "gamification" ? (
          <GamificationPanel />
        ) : (
          <SettingsPanel />
        )}
      </main>
      <NavTabs active={active} onChange={setTab} />
    </div>
  );
}

export default function Page() {
  return (
    <StoreProvider>
      <ThemeApplier />
      <ReminderScheduler />
      <Shell />
    </StoreProvider>
  );
}
