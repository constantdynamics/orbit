"use client";

import { useState } from "react";
import Header from "@/components/Header";
import NavTabs from "@/components/NavTabs";
import ChatPanel from "@/components/ChatPanel";
import HabitsPanel from "@/components/HabitsPanel";
import TimerPanel from "@/components/TimerPanel";
import InsightsPanel from "@/components/InsightsPanel";
import WelcomeOverlay from "@/components/WelcomeOverlay";

export type TabId = "chat" | "habits" | "timer" | "insights";
export type EnergyLevel = "low" | "medium" | "high";

export default function Home() {
  const [activeTab, setActiveTab] = useState<TabId>("chat");
  const [energy, setEnergy] = useState<EnergyLevel>("medium");
  const [started, setStarted] = useState(false);

  function handleStart(selectedEnergy: EnergyLevel) {
    setEnergy(selectedEnergy);
    setStarted(true);
  }

  return (
    <div className="app">
      {!started && <WelcomeOverlay onStart={handleStart} />}
      <Header />
      <NavTabs activeTab={activeTab} onTabChange={setActiveTab} />
      <ChatPanel active={activeTab === "chat"} energy={energy} started={started} />
      <HabitsPanel active={activeTab === "habits"} />
      <TimerPanel active={activeTab === "timer"} />
      <InsightsPanel active={activeTab === "insights"} />
    </div>
  );
}
