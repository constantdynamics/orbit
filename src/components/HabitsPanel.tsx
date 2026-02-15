"use client";

import { useState } from "react";
import { defaultHabits, type Habit } from "@/data/habits";
import styles from "./HabitsPanel.module.css";

const dayNames = ["Zo", "Ma", "Di", "Wo", "Do", "Vr", "Za"];
const today = new Date().getDay();

type Props = { active: boolean };

export default function HabitsPanel({ active }: Props) {
  const [habits, setHabits] = useState<Habit[]>(defaultHabits);

  function toggleDay(habitIdx: number, dayIdx: number) {
    setHabits((prev) =>
      prev.map((h, i) => {
        if (i !== habitIdx) return h;
        const weekly = [...h.weekly];
        weekly[dayIdx] = !weekly[dayIdx];
        return { ...h, weekly };
      })
    );
  }

  function addStretchHabit() {
    setHabits((prev) => [
      ...prev,
      {
        name: "Stretchen",
        icon: "\u{1F938}",
        color: "#ffd93d",
        streak: 0,
        weekly: [false, false, false, false, false, false, false],
        goal: 5,
      },
    ]);
  }

  return (
    <div className={`${styles.panel} ${active ? styles.active : ""}`}>
      <div className={styles.habitsContainer}>
        <div className={styles.sectionTitle}>Actieve Gewoontes</div>
        {habits.map((habit, hi) => {
          const done = habit.weekly.filter(Boolean).length;
          const pct = Math.round((done / habit.goal) * 100);
          return (
            <div key={habit.name} className={styles.habitCard}>
              <div className={styles.habitHeader}>
                <div className={styles.habitInfo}>
                  <div
                    className={styles.habitIcon}
                    style={{ background: `${habit.color}22` }}
                  >
                    {habit.icon}
                  </div>
                  <div>
                    <div className={styles.habitName}>{habit.name}</div>
                    <div className={styles.habitStreak}>
                      {habit.streak} dagen streak
                    </div>
                  </div>
                </div>
                <div className={styles.habitCount}>
                  {done}/{habit.goal}
                </div>
              </div>
              <div className={styles.habitDays}>
                {dayNames.map((day, di) => (
                  <div
                    key={di}
                    className={`${styles.habitDay} ${habit.weekly[di] ? styles.done : ""} ${di === today ? styles.today : ""}`}
                    onClick={() => toggleDay(hi, di)}
                  >
                    {day}
                  </div>
                ))}
              </div>
              <div className={styles.habitProgress}>
                <div
                  className={styles.habitProgressBar}
                  style={{
                    width: `${Math.min(pct, 100)}%`,
                    background: habit.color,
                  }}
                />
              </div>
            </div>
          );
        })}

        <div className={styles.sectionTitle} style={{ marginTop: 20 }}>
          Suggesties van Orbit
        </div>
        <div className={styles.suggestionCard}>
          <div className={styles.habitHeader}>
            <div className={styles.habitInfo}>
              <div
                className={styles.habitIcon}
                style={{ background: "rgba(108,99,255,0.15)" }}
              >
                &#128161;
              </div>
              <div>
                <div className={styles.habitName}>Ochtend stretchen</div>
                <div className={styles.habitMeta}>5 minuten na het opstaan</div>
              </div>
            </div>
          </div>
          <p className={styles.suggestionText}>
            Je geeft aan vaak stijf te zijn. 5 minuten stretchen kan je energie
            flink verbeteren.
          </p>
          <div className={styles.suggestionActions}>
            <div className={styles.suggestionChip} onClick={addStretchHabit}>
              Proberen
            </div>
            <div className={styles.suggestionChipSecondary}>Later</div>
          </div>
        </div>
      </div>
    </div>
  );
}
