"use client";

import { useState } from "react";
import { ThemeApplier } from "@/lib/ThemeContext";
import { useHydrated } from "@/store/hooks";
import { StoreProvider } from "@/store/StoreProvider";
import Header from "@/components/Header";
import NavTabs, { type TabId } from "@/components/NavTabs";
import NuPanel from "@/components/NuPanel";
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

  const startTimer = (p: PrimedTimer) => {
    setPrimed(p);
    setTab("timer");
  };

  return (
    <div className="app">
      <Header />
      <main className="appMain">
        {!hydrated ? (
          <BootSkeleton />
        ) : tab === "nu" ? (
          <NuPanel onNavigate={setTab} onStartTimer={startTimer} />
        ) : tab === "planning" ? (
          <PlanningPanel />
        ) : tab === "taken" ? (
          <TasksPanel />
        ) : tab === "gewoontes" ? (
          <HabitsPanel />
        ) : tab === "timer" ? (
          <TimerPanel primed={primed} onConsumed={() => setPrimed(null)} />
        ) : tab === "inzichten" ? (
          <InsightsPanel />
        ) : tab === "gamification" ? (
          <GamificationPanel />
        ) : (
          <SettingsPanel />
        )}
      </main>
      <NavTabs active={tab} onChange={setTab} />
    </div>
  );
}

export default function Page() {
  return (
    <StoreProvider>
      <ThemeApplier />
      <Shell />
    </StoreProvider>
  );
}
