"use client";

import { useEffect, useState } from "react";
import { todayKey } from "@/domain/time";
import { getNotificationPermission, scheduleHabitReminders } from "@/lib/notifications";
import { useStore } from "@/store/hooks";

// Arms today's habit reminders (habit.reminder_time) as local notifications.
// Local only: they fire while the app/tab is open — no push infrastructure.
// Re-arms when habits or the notification setting change, and when the date
// flips while the app stays open.
export function ReminderScheduler() {
  const enabled = useStore((s) => s.settings.notificationsEnabled);
  const habits = useStore((s) => s.habits);
  const [day, setDay] = useState(() => todayKey(new Date()));

  useEffect(() => {
    // Same-value setState bails out, so this only re-renders at midnight.
    const id = setInterval(() => setDay(todayKey(new Date())), 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    void day; // dependency: re-arm for the new date
    if (!enabled || getNotificationPermission() !== "granted") return;
    return scheduleHabitReminders(habits.filter((h) => !h.archived));
  }, [enabled, habits, day]);

  return null;
}
