"use client";

import { useState, useCallback, useEffect, useRef } from "react";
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

// Undo state (#13)
type UndoAction = {
  label: string;
  undo: () => void;
};

function AppContent() {
  const [activeTab, setActiveTab] = useState<TabId>("planning");
  const [energy, setEnergy] = useState<EnergyLevel>("medium");
  const [started, setStarted] = useState(false);
  const [tasks, setTasks] = useState<Task[]>(defaultTasks);
  const [habits] = useState<Habit[]>(defaultHabits);

  // Undo (#13)
  const [undoAction, setUndoAction] = useState<UndoAction | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function showUndo(label: string, undo: () => void) {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndoAction({ label, undo });
    undoTimer.current = setTimeout(() => setUndoAction(null), 5000);
  }

  function handleUndo() {
    if (undoAction) {
      undoAction.undo();
      setUndoAction(null);
      if (undoTimer.current) clearTimeout(undoTimer.current);
    }
  }

  // Task changes with undo support
  function handleTasksChange(newTasks: Task[]) {
    const oldTasks = tasks;
    const removed = oldTasks.filter((t) => !newTasks.find((n) => n.id === t.id));
    setTasks(newTasks);
    if (removed.length > 0) {
      showUndo(`"${removed[0].title}" verwijderd`, () => setTasks(oldTasks));
    }
  }

  function handleStart(selectedEnergy: EnergyLevel) {
    setEnergy(selectedEnergy);
    setStarted(true);
  }

  const handleAddTaskFromChat = useCallback((task: Task) => {
    setTasks((prev) => [...prev, task]);
  }, []);

  // Version history backup (#88) - auto-save to localStorage
  useEffect(() => {
    const save = () => {
      const snapshot = {
        tasks,
        timestamp: new Date().toISOString(),
      };
      const history = JSON.parse(localStorage.getItem("orbit-version-history") || "[]");
      history.push(snapshot);
      // Keep last 50 snapshots
      if (history.length > 50) history.splice(0, history.length - 50);
      localStorage.setItem("orbit-version-history", JSON.stringify(history));
    };
    const timer = setTimeout(save, 30000); // Auto-save every 30s
    return () => clearTimeout(timer);
  }, [tasks]);

  return (
    <div className="app">
      {!started && <WelcomeOverlay onStart={handleStart} />}
      <Header />
      <NavTabs activeTab={activeTab} onTabChange={setActiveTab} />
      <PlanningPanel active={activeTab === "planning"} />
      <ChatPanel active={activeTab === "chat"} energy={energy} started={started} onAddTask={handleAddTaskFromChat} />
      <TasksPanel active={activeTab === "tasks"} tasks={tasks} onTasksChange={handleTasksChange} />
      <HabitsPanel active={activeTab === "habits"} />
      <TimerPanel active={activeTab === "timer"} tasks={tasks} />
      <InsightsPanel active={activeTab === "insights"} tasks={tasks} habits={habits} />
      <GamificationPanel active={activeTab === "gamification"} />
      <SettingsPanel active={activeTab === "settings"} />

      {/* Undo toast (#13) */}
      {undoAction && (
        <div className="undoToast">
          <span>{undoAction.label}</span>
          <button onClick={handleUndo}>Ongedaan maken</button>
        </div>
      )}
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
