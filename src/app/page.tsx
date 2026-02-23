"use client";

import { useState, useCallback } from "react";
import Header from "@/components/Header";
import NavTabs from "@/components/NavTabs";
import PlanningPanel from "@/components/PlanningPanel";
import ChatPanel from "@/components/ChatPanel";
import TasksPanel from "@/components/TasksPanel";
import HabitsPanel from "@/components/HabitsPanel";
import TimerPanel from "@/components/TimerPanel";
import InsightsPanel from "@/components/InsightsPanel";
import GamificationPanel from "@/components/GamificationPanel";
import SettingsPanel from "@/components/SettingsPanel";
import WelcomeOverlay from "@/components/WelcomeOverlay";
import { ThemeProvider } from "@/lib/ThemeContext";
import { defaultTasks, type Task } from "@/data/tasks";
import { defaultHabits, type Habit } from "@/data/habits";

export type TabId = "planning" | "chat" | "tasks" | "habits" | "timer" | "insights" | "gamification" | "settings";
export type EnergyLevel = "low" | "medium" | "high";

function AppContent() {
  const [activeTab, setActiveTab] = useState<TabId>("planning");
  const [energy, setEnergy] = useState<EnergyLevel>("medium");
  const [started, setStarted] = useState(false);
  const [tasks, setTasks] = useState<Task[]>(defaultTasks);
  const [habits] = useState<Habit[]>(defaultHabits);

  function handleStart(selectedEnergy: EnergyLevel) {
    setEnergy(selectedEnergy);
    setStarted(true);
  }

  const handleAddTaskFromChat = useCallback((task: Task) => {
    setTasks((prev) => [...prev, task]);
  }, []);

  return (
    <div className="app">
      {!started && <WelcomeOverlay onStart={handleStart} />}
      <Header />
      <NavTabs activeTab={activeTab} onTabChange={setActiveTab} />
      <PlanningPanel active={activeTab === "planning"} />
      <ChatPanel active={activeTab === "chat"} energy={energy} started={started} onAddTask={handleAddTaskFromChat} />
      <TasksPanel active={activeTab === "tasks"} tasks={tasks} onTasksChange={setTasks} />
      <HabitsPanel active={activeTab === "habits"} />
      <TimerPanel active={activeTab === "timer"} tasks={tasks} />
      <InsightsPanel active={activeTab === "insights"} tasks={tasks} habits={habits} />
      <GamificationPanel active={activeTab === "gamification"} />
      <SettingsPanel active={activeTab === "settings"} />
    </div>
  );
}

export default function Home() {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
}
