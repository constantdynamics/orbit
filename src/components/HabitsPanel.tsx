"use client";

import { useState } from "react";
import { defaultHabits, habitIcons, habitColors, MILESTONE_THRESHOLDS, type Habit } from "@/data/habits";
import styles from "./HabitsPanel.module.css";

const dayNames = ["Zo", "Ma", "Di", "Wo", "Do", "Vr", "Za"];
const today = new Date().getDay();

type Props = { active: boolean };

export default function HabitsPanel({ active }: Props) {
  const [habits, setHabits] = useState<Habit[]>(defaultHabits);
  const [showAdd, setShowAdd] = useState(false);
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [milestonePopup, setMilestonePopup] = useState<{ habit: string; milestone: number } | null>(null);

  const activeHabits = habits.filter((h) => !h.archived);
  const archivedHabits = habits.filter((h) => h.archived);

  function toggleDay(habitId: string, dayIdx: number) {
    setHabits((prev) =>
      prev.map((h) => {
        if (h.id !== habitId) return h;
        const weekly = [...h.weekly];
        weekly[dayIdx] = !weekly[dayIdx];

        const newDone = weekly.filter(Boolean).length;
        let newStreak = h.streak;
        if (weekly[dayIdx]) {
          newStreak = h.streak + 1;
        } else {
          newStreak = Math.max(0, h.streak - 1);
        }

        const newMilestones = [...h.milestones_reached];
        for (const threshold of MILESTONE_THRESHOLDS) {
          if (newStreak >= threshold && !newMilestones.includes(threshold)) {
            newMilestones.push(threshold);
            setMilestonePopup({ habit: h.name, milestone: threshold });
            setTimeout(() => setMilestonePopup(null), 3000);
          }
        }

        return { ...h, weekly, streak: newStreak, milestones_reached: newMilestones };
      })
    );
  }

  function useStreakFreeze(habitId: string) {
    setHabits((prev) =>
      prev.map((h) => {
        if (h.id !== habitId || h.streak_freezes <= 0) return h;
        return { ...h, streak_freezes: h.streak_freezes - 1 };
      })
    );
  }

  function archiveHabit(habitId: string) {
    setHabits((prev) =>
      prev.map((h) => (h.id === habitId ? { ...h, archived: true } : h))
    );
  }

  function restoreHabit(habitId: string) {
    setHabits((prev) =>
      prev.map((h) => (h.id === habitId ? { ...h, archived: false } : h))
    );
  }

  function deleteHabit(habitId: string) {
    setHabits((prev) => prev.filter((h) => h.id !== habitId));
  }

  function saveHabit(habit: Habit) {
    if (editingHabit) {
      setHabits((prev) => prev.map((h) => (h.id === habit.id ? habit : h)));
    } else {
      setHabits((prev) => [...prev, habit]);
    }
    setShowAdd(false);
    setEditingHabit(null);
  }

  return (
    <div className={`${styles.panel} ${active ? styles.active : ""}`}>
      <div className={styles.habitsContainer}>
        {milestonePopup && (
          <div className={styles.milestonePopup}>
            <span className={styles.milestoneIcon}>&#127942;</span>
            <div>
              <strong>Milestone bereikt!</strong>
              <div>{milestonePopup.habit}: {milestonePopup.milestone} dagen streak!</div>
            </div>
          </div>
        )}

        <div className={styles.topBar}>
          <div className={styles.sectionTitle}>Actieve Gewoontes</div>
          <button className={styles.addHabitBtn} onClick={() => { setEditingHabit(null); setShowAdd(true); }}>
            + Nieuw
          </button>
        </div>

        {activeHabits.map((habit) => {
          const done = habit.weekly.filter(Boolean).length;
          const pct = Math.round((done / habit.goal) * 100);
          const nextMilestone = MILESTONE_THRESHOLDS.find((t) => !habit.milestones_reached.includes(t)) || null;

          return (
            <div key={habit.id} className={styles.habitCard}>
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
                      {habit.streak_freezes > 0 && (
                        <span
                          className={styles.freezeBadge}
                          title={`${habit.streak_freezes} streak freezes beschikbaar`}
                          onClick={() => useStreakFreeze(habit.id)}
                        >
                          &#10052; {habit.streak_freezes}
                        </span>
                      )}
                    </div>
                    {habit.scheduled_time && (
                      <div className={styles.scheduledTime}>&#128340; {habit.scheduled_time}</div>
                    )}
                    {habit.reminder_time && (
                      <div className={styles.reminderTime}>&#128276; {habit.reminder_time}</div>
                    )}
                  </div>
                </div>
                <div className={styles.habitActions}>
                  <div className={styles.habitCount}>{done}/{habit.goal}</div>
                  <button className={styles.editHabitBtn} onClick={() => { setEditingHabit(habit); setShowAdd(true); }}>&#9998;</button>
                  <button className={styles.archiveHabitBtn} onClick={() => archiveHabit(habit.id)}>&#128451;</button>
                </div>
              </div>

              <div className={styles.habitDays}>
                {dayNames.map((day, di) => (
                  <div
                    key={di}
                    className={`${styles.habitDay} ${habit.weekly[di] ? styles.done : ""} ${di === today ? styles.today : ""}`}
                    onClick={() => toggleDay(habit.id, di)}
                  >
                    {day}
                  </div>
                ))}
              </div>

              <div className={styles.habitProgress}>
                <div
                  className={styles.habitProgressBar}
                  style={{ width: `${Math.min(pct, 100)}%`, background: habit.color }}
                />
              </div>

              {nextMilestone && (
                <div className={styles.milestoneTracker}>
                  <span className={styles.milestoneLabel}>Volgende milestone:</span>
                  <span className={styles.milestoneValue}>{nextMilestone} dagen</span>
                  <div className={styles.milestoneBar}>
                    <div
                      className={styles.milestoneBarFill}
                      style={{
                        width: `${Math.min((habit.streak / nextMilestone) * 100, 100)}%`,
                        background: habit.color,
                      }}
                    />
                  </div>
                </div>
              )}

              {habit.milestones_reached.length > 0 && (
                <div className={styles.milestonesBadges}>
                  {habit.milestones_reached.map((m) => (
                    <span key={m} className={styles.milestoneBadge} style={{ borderColor: habit.color, color: habit.color }}>
                      {m}d &#127942;
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {archivedHabits.length > 0 && (
          <>
            <button className={styles.archivedToggle} onClick={() => setShowArchived(!showArchived)}>
              {showArchived ? "Verberg" : "Toon"} gearchiveerd ({archivedHabits.length})
            </button>
            {showArchived &&
              archivedHabits.map((habit) => (
                <div key={habit.id} className={`${styles.habitCard} ${styles.archivedCard}`}>
                  <div className={styles.habitHeader}>
                    <div className={styles.habitInfo}>
                      <div className={styles.habitIcon} style={{ background: `${habit.color}22` }}>
                        {habit.icon}
                      </div>
                      <div>
                        <div className={styles.habitName}>{habit.name}</div>
                        <div className={styles.habitStreak}>{habit.streak} dagen streak (gearchiveerd)</div>
                      </div>
                    </div>
                    <div className={styles.habitActions}>
                      <button className={styles.editHabitBtn} onClick={() => restoreHabit(habit.id)}>&#8634;</button>
                      <button className={styles.archiveHabitBtn} onClick={() => deleteHabit(habit.id)}>&#128465;</button>
                    </div>
                  </div>
                </div>
              ))}
          </>
        )}
      </div>

      {showAdd && (
        <HabitForm
          habit={editingHabit}
          onSave={saveHabit}
          onClose={() => { setShowAdd(false); setEditingHabit(null); }}
        />
      )}
    </div>
  );
}

function HabitForm({
  habit,
  onSave,
  onClose,
}: {
  habit: Habit | null;
  onSave: (habit: Habit) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(habit?.name || "");
  const [icon, setIcon] = useState(habit?.icon || habitIcons[0]);
  const [color, setColor] = useState(habit?.color || habitColors[0]);
  const [goal, setGoal] = useState(habit?.goal || 5);
  const [reminderTime, setReminderTime] = useState(habit?.reminder_time || "");
  const [scheduledTime, setScheduledTime] = useState(habit?.scheduled_time || "");

  function handleSave() {
    if (!name.trim()) return;
    onSave({
      id: habit?.id || `habit-new-${Date.now()}`,
      name: name.trim(),
      icon,
      color,
      streak: habit?.streak || 0,
      weekly: habit?.weekly || [false, false, false, false, false, false, false],
      goal,
      archived: false,
      reminder_time: reminderTime || null,
      scheduled_time: scheduledTime || null,
      streak_freezes: habit?.streak_freezes ?? 3,
      milestones_reached: habit?.milestones_reached || [],
    });
  }

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.form} onClick={(e) => e.stopPropagation()}>
        <h3>{habit ? "Gewoonte bewerken" : "Nieuwe gewoonte"}</h3>

        <input
          className={styles.formInput}
          placeholder="Naam van de gewoonte..."
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />

        <div className={styles.formRow}>
          <label>Icoon</label>
          <div className={styles.iconGrid}>
            {habitIcons.map((ic) => (
              <div
                key={ic}
                className={`${styles.iconOption} ${icon === ic ? styles.iconSelected : ""}`}
                onClick={() => setIcon(ic)}
              >
                {ic}
              </div>
            ))}
          </div>
        </div>

        <div className={styles.formRow}>
          <label>Kleur</label>
          <div className={styles.colorGrid}>
            {habitColors.map((c) => (
              <div
                key={c}
                className={`${styles.colorOption} ${color === c ? styles.colorSelected : ""}`}
                style={{ background: c }}
                onClick={() => setColor(c)}
              />
            ))}
          </div>
        </div>

        <div className={styles.formRow}>
          <label>Weekdoel (dagen per week)</label>
          <div className={styles.goalSelect}>
            {[1, 2, 3, 4, 5, 6, 7].map((g) => (
              <button
                key={g}
                className={`${styles.goalBtn} ${goal === g ? styles.goalActive : ""}`}
                onClick={() => setGoal(g)}
              >
                {g}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.formRow}>
          <label>Herinnering (optioneel)</label>
          <input
            type="time"
            className={styles.formInput}
            value={reminderTime}
            onChange={(e) => setReminderTime(e.target.value)}
          />
        </div>

        <div className={styles.formRow}>
          <label>Ingepland tijdstip (optioneel)</label>
          <input
            type="time"
            className={styles.formInput}
            value={scheduledTime}
            onChange={(e) => setScheduledTime(e.target.value)}
          />
        </div>

        <div className={styles.formActions}>
          <button className={styles.cancelBtn} onClick={onClose}>Annuleren</button>
          <button className={styles.saveBtn} onClick={handleSave}>
            {habit ? "Opslaan" : "Toevoegen"}
          </button>
        </div>
      </div>
    </div>
  );
}
