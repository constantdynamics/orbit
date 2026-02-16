"use client";

import type { Task } from "@/data/tasks";
import type { Habit } from "@/data/habits";
import styles from "./InsightsPanel.module.css";

type Props = {
  active: boolean;
  tasks: Task[];
  habits: Habit[];
};

const energySegments = [
  { label: "6u", bg: "rgba(67,233,123,0.15)", color: "var(--accent3)" },
  { label: "8u", bg: "rgba(67,233,123,0.25)", color: "var(--accent3)" },
  { label: "10u", bg: "rgba(67,233,123,0.4)", color: "var(--accent3)" },
  { label: "12u", bg: "rgba(67,233,123,0.5)", color: "white" },
  { label: "14u", bg: "rgba(255,101,132,0.3)", color: "var(--accent2)" },
  { label: "16u", bg: "rgba(108,99,255,0.3)", color: "var(--accent)" },
  { label: "18u", bg: "rgba(108,99,255,0.2)", color: "var(--accent)" },
  { label: "20u", bg: "rgba(255,255,255,0.05)", color: "var(--text3)" },
];

function calculateProductivityScore(tasks: Task[], habits: Habit[]): number {
  const totalTasks = tasks.length || 1;
  const completedTasks = tasks.filter((t) => t.completed).length;
  const taskScore = (completedTasks / totalTasks) * 40;

  const activeHabits = habits.filter((h) => !h.archived);
  const totalGoals = activeHabits.reduce((acc, h) => acc + h.goal, 0) || 1;
  const totalDone = activeHabits.reduce((acc, h) => acc + h.weekly.filter(Boolean).length, 0);
  const habitScore = Math.min((totalDone / totalGoals) * 30, 30);

  const avgStreak = activeHabits.length > 0
    ? activeHabits.reduce((acc, h) => acc + h.streak, 0) / activeHabits.length
    : 0;
  const streakScore = Math.min(avgStreak * 2, 20);

  const consistencyBonus = activeHabits.filter((h) => h.weekly.filter(Boolean).length >= h.goal).length;
  const consistencyScore = Math.min(consistencyBonus * 2.5, 10);

  return Math.round(Math.min(taskScore + habitScore + streakScore + consistencyScore, 100));
}

function getScoreColor(score: number): string {
  if (score >= 80) return "var(--accent3)";
  if (score >= 60) return "var(--accent)";
  if (score >= 40) return "#ffd93d";
  return "var(--accent2)";
}

function getScoreLabel(score: number): string {
  if (score >= 80) return "Uitstekend!";
  if (score >= 60) return "Goed bezig";
  if (score >= 40) return "Op de goede weg";
  return "Kan beter";
}

export default function InsightsPanel({ active, tasks, habits }: Props) {
  const completedTasks = tasks.filter((t) => t.completed).length;
  const activeHabits = habits.filter((h) => !h.archived);
  const totalHabitsDone = activeHabits.reduce((acc, h) => acc + h.weekly.filter(Boolean).length, 0);
  const score = calculateProductivityScore(tasks, habits);
  const scoreColor = getScoreColor(score);

  const scoreCircumference = 2 * Math.PI * 54;
  const scoreOffset = scoreCircumference * (1 - score / 100);

  return (
    <div className={`${styles.panel} ${active ? styles.active : ""}`}>
      <div className={styles.insightsContainer}>
        <div className={styles.sectionTitle}>Productiviteitsscore</div>
        <div className={styles.scoreCard}>
          <div className={styles.scoreCircle}>
            <svg viewBox="0 0 120 120">
              <circle cx="60" cy="60" r="54" fill="none" stroke="var(--surface2)" strokeWidth="8" />
              <circle
                cx="60" cy="60" r="54"
                fill="none"
                stroke={scoreColor}
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={scoreCircumference}
                strokeDashoffset={scoreOffset}
                style={{ transform: "rotate(-90deg)", transformOrigin: "center", transition: "stroke-dashoffset 1s ease-out" }}
              />
            </svg>
            <div className={styles.scoreValue} style={{ color: scoreColor }}>{score}</div>
          </div>
          <div className={styles.scoreInfo}>
            <div className={styles.scoreLabel} style={{ color: scoreColor }}>{getScoreLabel(score)}</div>
            <div className={styles.scoreBreakdown}>
              <div className={styles.breakdownItem}>
                <span className={styles.breakdownDot} style={{ background: "var(--accent3)" }} />
                Taken: {completedTasks}/{tasks.length}
              </div>
              <div className={styles.breakdownItem}>
                <span className={styles.breakdownDot} style={{ background: "var(--accent)" }} />
                Gewoontes: {totalHabitsDone} dagen
              </div>
              <div className={styles.breakdownItem}>
                <span className={styles.breakdownDot} style={{ background: "#ffd93d" }} />
                Streaks actief: {activeHabits.filter((h) => h.streak > 0).length}
              </div>
            </div>
          </div>
        </div>

        <div className={styles.sectionTitle} style={{ marginTop: 20 }}>Vandaag</div>
        <div className={styles.statGrid}>
          <div className={styles.statCard}>
            <div className={styles.statValue} style={{ color: "var(--accent3)" }}>{completedTasks}</div>
            <div className={styles.statLabel}>Taken voltooid</div>
          </div>
          <div className={styles.statCard}>
            <div className={styles.statValue} style={{ color: "var(--accent)" }}>{totalHabitsDone}</div>
            <div className={styles.statLabel}>Gewoontes gedaan</div>
          </div>
          <div className={styles.statCard}>
            <div className={styles.statValue} style={{ color: "var(--accent2)" }}>
              {activeHabits.length > 0 ? Math.round(activeHabits.reduce((a, h) => a + h.streak, 0) / activeHabits.length) : 0}
            </div>
            <div className={styles.statLabel}>Gem. streak</div>
          </div>
          <div className={styles.statCard}>
            <div className={styles.statValue} style={{ color: "#ffd93d" }}>
              {tasks.filter((t) => !t.completed && t.deadline).length}
            </div>
            <div className={styles.statLabel}>Deadlines open</div>
          </div>
        </div>

        <div className={styles.sectionTitle} style={{ marginTop: 20 }}>Energieniveau vandaag</div>
        <div className={styles.insightCard}>
          <div className={styles.energyBar}>
            {energySegments.map((seg, i) => (
              <div key={i} className={styles.energySegment} style={{ background: seg.bg, color: seg.color }}>
                {seg.label}
              </div>
            ))}
          </div>
          <p className={styles.energyNote}>Je piekenergie is rond 10:00-12:00. Plan je moeilijkste taken dan.</p>
        </div>

        <div className={styles.sectionTitle} style={{ marginTop: 20 }}>Orbit Inzichten</div>
        {[
          {
            icon: "\u{1F331}",
            title: "Gewoonte groei",
            text: activeHabits.length > 0
              ? `Je houdt ${activeHabits.filter((h) => h.streak > 0).length} van ${activeHabits.length} gewoontes actief bij. ${activeHabits.some((h) => h.streak >= 7) ? "Je hebt al minstens 1 week streak!" : "Blijf volhouden voor je eerste week streak!"}`
              : "Voeg gewoontes toe om hier inzichten te zien.",
          },
          {
            icon: "\u23F0",
            title: "Timing patroon",
            text: `Je hebt ${completedTasks} taken afgerond. ${completedTasks >= 3 ? "Goed bezig! Probeer je moeilijkste taken in de ochtend te doen." : "Begin met kleine taken om momentum op te bouwen."}`,
          },
          {
            icon: "\u{1F3AF}",
            title: "Focus tip",
            text: score >= 60
              ? "Je productiviteitsscore is sterk. Probeer een Pomodoro sessie om nog meer te bereiken!"
              : "Probeer vandaag 1 extra taak af te ronden om je score te verhogen.",
          },
        ].map((ins, i) => (
          <div key={i} className={styles.insightCard}>
            <div className={styles.insightIcon}>{ins.icon}</div>
            <h3>{ins.title}</h3>
            <p>{ins.text}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
