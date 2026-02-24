"use client";

import { useState, useEffect } from "react";
import {
  defaultHabits,
  habitIcons,
  habitColors,
  MILESTONE_THRESHOLDS,
  TROPHIES,
  BATTLE_PRESETS,
  calculateRaceData,
  getEarnedTrophies,
  getNextTrophy,
  getBattleBalance,
  getBattleRatio,
  getBalanceColor,
  getRatioColor,
  isBattleCooldownActive,
  getCooldownRemaining,
  formatCooldown,
  type Habit,
  type RaceData,
  type BattleDayData,
} from "@/data/habits";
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
  const [trophyPopup, setTrophyPopup] = useState<{ habit: string; trophy: string } | null>(null);
  const [battleBurst, setBattleBurst] = useState<{ id: string; text: string } | null>(null);

  const activeHabits = habits.filter((h) => !h.archived);
  const archivedHabits = habits.filter((h) => h.archived);

  // Battle check-in handler
  function battleCheckIn(habitId: string, result: "good" | "bad") {
    setHabits((prev) =>
      prev.map((h) => {
        if (h.id !== habitId || !h.battle_mode) return h;
        if (isBattleCooldownActive(h)) return h;

        const newToday = { ...h.battle_today };
        if (result === "good") {
          newToday.good++;
        } else {
          newToday.bad++;
        }
        newToday.entries = [
          ...newToday.entries,
          { timestamp: Date.now(), result },
        ];

        // Set cooldown
        const cooldownEnd = Date.now() + h.battle_cooldown_minutes * 60 * 1000;

        // Show burst animation
        setBattleBurst({
          id: h.id,
          text: result === "good" ? "\u{2705}" : "\u{274C}",
        });
        setTimeout(() => setBattleBurst(null), 600);

        return {
          ...h,
          battle_today: newToday,
          battle_cooldown_end: cooldownEnd,
        };
      })
    );
  }

  function toggleDay(habitId: string, dayIdx: number) {
    setHabits((prev) =>
      prev.map((h) => {
        if (h.id !== habitId) return h;
        const weekly = [...h.weekly];
        weekly[dayIdx] = !weekly[dayIdx];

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

        const oldTrophies = getEarnedTrophies(h.streak);
        const newTrophies = getEarnedTrophies(newStreak);
        if (newTrophies.length > oldTrophies.length) {
          const latestTrophy = newTrophies[newTrophies.length - 1];
          setTrophyPopup({ habit: h.name, trophy: `${latestTrophy.emoji} ${latestTrophy.name}` });
          setTimeout(() => setTrophyPopup(null), 3500);
        }

        const newPR = Math.max(h.personal_record, newStreak);
        let newHistory = [...h.streak_history];
        if (!weekly[dayIdx] && h.streak > 0 && !newHistory.includes(h.streak)) {
          newHistory = [...newHistory, h.streak];
        }

        return {
          ...h,
          weekly,
          streak: newStreak,
          milestones_reached: newMilestones,
          personal_record: newPR,
          streak_history: newHistory,
        };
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
        {trophyPopup && (
          <div className={styles.trophyPopup}>
            <span style={{ fontSize: 28 }}>{"\u{1F3C6}"}</span>
            <div>
              <strong>Trofee ontgrendeld!</strong>
              <div style={{ fontSize: 13 }}>{trophyPopup.habit}: {trophyPopup.trophy}</div>
            </div>
          </div>
        )}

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

        <div className={styles.raceLegend}>
          <span className={styles.legendItem}>
            <span className={`${styles.legendDot} ${styles.legendDotAhead}`} /> Voor je
          </span>
          <span className={styles.legendItem}>
            <span className={`${styles.legendDot} ${styles.legendDotCurrent}`} /> Jij nu
          </span>
          <span className={styles.legendItem}>
            <span className={`${styles.legendDot} ${styles.legendDotBeaten}`} /> Verslagen
          </span>
        </div>

        {activeHabits.map((habit) =>
          habit.battle_mode ? (
            <BattleCard
              key={habit.id}
              habit={habit}
              onCheckIn={battleCheckIn}
              onEdit={() => { setEditingHabit(habit); setShowAdd(true); }}
              onArchive={() => archiveHabit(habit.id)}
              burst={battleBurst?.id === habit.id ? battleBurst.text : null}
            />
          ) : (
            <RegularHabitCard
              key={habit.id}
              habit={habit}
              onToggleDay={toggleDay}
              onUseFreeze={useStreakFreeze}
              onEdit={() => { setEditingHabit(habit); setShowAdd(true); }}
              onArchive={() => archiveHabit(habit.id)}
            />
          )
        )}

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

/* ═══ Battle Card Component (from HabitBattle) ═══ */
function BattleCard({
  habit,
  onCheckIn,
  onEdit,
  onArchive,
  burst,
}: {
  habit: Habit;
  onCheckIn: (id: string, result: "good" | "bad") => void;
  onEdit: () => void;
  onArchive: () => void;
  burst: string | null;
}) {
  const [cooldownMs, setCooldownMs] = useState(getCooldownRemaining(habit));

  useEffect(() => {
    if (!isBattleCooldownActive(habit)) {
      setCooldownMs(0);
      return;
    }
    const interval = setInterval(() => {
      const remaining = getCooldownRemaining(habit);
      setCooldownMs(remaining);
      if (remaining <= 0) clearInterval(interval);
    }, 1000);
    return () => clearInterval(interval);
  }, [habit.battle_cooldown_end]);

  const balance = getBattleBalance(habit.battle_today);
  const ratio = getBattleRatio(habit.battle_today);
  const total = habit.battle_today.good + habit.battle_today.bad;
  const isOnCooldown = cooldownMs > 0;

  // Yesterday data
  const yesterdayKey = new Date(Date.now() - 86400000).toISOString().split("T")[0];
  const yesterday = habit.battle_history[yesterdayKey] || { good: 0, bad: 0, entries: [] };
  const yesterdayBalance = getBattleBalance(yesterday);

  // Week data (last 7 days)
  const weekDays: { key: string; label: string; data: BattleDayData }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = d.toISOString().split("T")[0];
    const label = dayNames[d.getDay()];
    const data = i === 0 ? habit.battle_today : (habit.battle_history[key] || { good: 0, bad: 0, entries: [] });
    weekDays.push({ key, label, data });
  }

  return (
    <div
      className={`${styles.habitCard} ${styles.battleCard}`}
      style={{ borderLeftColor: habit.color, position: "relative" }}
    >
      {burst && <div className={styles.battleBurst}>{burst}</div>}

      <div className={styles.habitHeader}>
        <div className={styles.habitInfo}>
          <div className={styles.habitIcon} style={{ background: `${habit.color}22` }}>
            {habit.icon}
          </div>
          <div>
            <div className={styles.habitName}>{habit.name}</div>
            <div className={styles.habitStreak}>
              {habit.streak > 0 ? `${habit.streak} dagen streak` : "Battle modus"}
            </div>
          </div>
        </div>
        <div className={styles.habitActions}>
          <button className={styles.editHabitBtn} onClick={onEdit}>&#9998;</button>
          <button className={styles.archiveHabitBtn} onClick={onArchive}>&#128451;</button>
        </div>
      </div>

      {/* Battle question */}
      <div className={styles.battleQuestion}>
        {habit.battle_question || habit.name + "?"}
      </div>

      {/* Score display */}
      <div className={styles.battleScore}>
        <span className={styles.battleGood}>{habit.battle_today.good}</span>
        <span className={styles.battleVs}>vs</span>
        <span className={styles.battleBad}>{habit.battle_today.bad}</span>
      </div>

      {/* Balance */}
      <div className={styles.battleBalanceWrap}>
        <span
          className={`${styles.battleBalance} ${
            balance > 0 ? styles.balancePositive : balance < 0 ? styles.balanceNegative : styles.balanceNeutral
          }`}
        >
          {balance > 0 ? "+" : ""}{balance}
        </span>
      </div>

      {/* Progress bar */}
      {total > 0 && (
        <div className={styles.battleProgressBar}>
          <div
            className={styles.battleProgressFill}
            style={{
              width: `${ratio * 100}%`,
              background: getRatioColor(ratio),
            }}
          />
        </div>
      )}

      {/* Cooldown display */}
      {isOnCooldown && (
        <div className={styles.battleCooldown}>
          <span className={styles.cooldownIcon}>&#9201;</span>
          <span className={styles.cooldownText}>Volgende check-in over</span>
          <span className={styles.cooldownTimer}>{formatCooldown(cooldownMs)}</span>
        </div>
      )}

      {/* Action buttons */}
      <div className={styles.battleActions}>
        <button
          className={`${styles.battleYesBtn} ${isOnCooldown ? styles.battleBtnDisabled : ""}`}
          onClick={() => onCheckIn(habit.id, "good")}
        >
          &#10003;
        </button>
        <button
          className={`${styles.battleNoBtn} ${isOnCooldown ? styles.battleBtnDisabled : ""}`}
          onClick={() => onCheckIn(habit.id, "bad")}
        >
          &#10007;
        </button>
      </div>

      {/* Today vs Yesterday */}
      <div className={styles.battleComparison}>
        <div className={styles.battleCompDay}>
          <div className={styles.battleCompLabel}>Vandaag</div>
          <div className={styles.battleCompValue} style={{ color: getBalanceColor(balance) }}>
            {balance > 0 ? "+" : ""}{balance}
          </div>
        </div>
        <div className={styles.battleCompDay}>
          <div className={styles.battleCompLabel}>Gisteren</div>
          <div className={styles.battleCompValue} style={{ color: getBalanceColor(yesterdayBalance) }}>
            {yesterdayBalance > 0 ? "+" : ""}{yesterdayBalance}
          </div>
        </div>
      </div>

      {/* Week grid */}
      <div className={styles.battleWeekGrid}>
        {weekDays.map((wd) => {
          const dayTotal = wd.data.good + wd.data.bad;
          const dayBal = getBattleBalance(wd.data);
          const dayRatio = getBattleRatio(wd.data);
          return (
            <div
              key={wd.key}
              className={styles.battleWeekDay}
              style={{ background: dayTotal > 0 ? getRatioColor(dayRatio) : "var(--surface2)" }}
              title={`${wd.label}: ${dayBal > 0 ? "+" : ""}${dayBal}`}
            >
              {dayTotal > 0 ? (dayBal > 0 ? `+${dayBal}` : dayBal) : wd.label}
            </div>
          );
        })}
      </div>

      {/* Trophies */}
      <div className={styles.trophySection}>
        {TROPHIES.map((trophy) => {
          const earned = habit.streak >= trophy.requiredDays;
          return (
            <span
              key={trophy.level}
              className={`${styles.trophyBadge} ${earned ? styles.trophyBadgeEarned : styles.trophyBadgeLocked}`}
            >
              {trophy.emoji} {trophy.requiredDays}d
            </span>
          );
        })}
      </div>
    </div>
  );
}

/* ═══ Regular Habit Card ═══ */
function RegularHabitCard({
  habit,
  onToggleDay,
  onUseFreeze,
  onEdit,
  onArchive,
}: {
  habit: Habit;
  onToggleDay: (id: string, day: number) => void;
  onUseFreeze: (id: string) => void;
  onEdit: () => void;
  onArchive: () => void;
}) {
  const done = habit.weekly.filter(Boolean).length;
  const pct = Math.round((done / habit.goal) * 100);
  const nextMilestone = MILESTONE_THRESHOLDS.find((t) => !habit.milestones_reached.includes(t)) || null;
  const raceData = calculateRaceData(habit);
  const earnedTrophies = getEarnedTrophies(habit.streak);
  const nextTrophy = getNextTrophy(habit.streak);

  return (
    <div className={styles.habitCard}>
      <div className={styles.habitHeader}>
        <div className={styles.habitInfo}>
          <div className={styles.habitIcon} style={{ background: `${habit.color}22` }}>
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
                  onClick={() => onUseFreeze(habit.id)}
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
          <button className={styles.editHabitBtn} onClick={onEdit}>&#9998;</button>
          <button className={styles.archiveHabitBtn} onClick={onArchive}>&#128451;</button>
        </div>
      </div>

      <div className={styles.habitDays}>
        {dayNames.map((day, di) => (
          <div
            key={di}
            className={`${styles.habitDay} ${habit.weekly[di] ? styles.done : ""} ${di === today ? styles.today : ""}`}
            onClick={() => onToggleDay(habit.id, di)}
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

      <RaceVisualization raceData={raceData} habit={habit} />

      <div className={styles.trophySection}>
        {TROPHIES.map((trophy) => {
          const earned = earnedTrophies.some((t) => t.level === trophy.level);
          return (
            <span
              key={trophy.level}
              className={`${styles.trophyBadge} ${earned ? styles.trophyBadgeEarned : styles.trophyBadgeLocked}`}
              title={`${trophy.name}: ${trophy.requiredDays} dagen streak`}
            >
              {trophy.emoji} {trophy.requiredDays}d
            </span>
          );
        })}
      </div>
      {nextTrophy && (
        <div className={styles.trophyNextInfo}>
          Nog {nextTrophy.requiredDays - habit.streak} dag{nextTrophy.requiredDays - habit.streak !== 1 ? "en" : ""} tot {nextTrophy.emoji} {nextTrophy.name}
        </div>
      )}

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
}

/* ═══ Race Visualization ═══ */
function RaceVisualization({ raceData, habit }: { raceData: RaceData; habit: Habit }) {
  if (raceData.positions.length <= 1 && raceData.positions[0]?.value === 0) {
    return null;
  }

  return (
    <div className={styles.raceSection}>
      <div className={styles.raceLabel}>Race positie</div>
      <div className={styles.raceTrack}>
        {raceData.positions.map((pos, index) => {
          const posNumber = index + 1;
          const isAhead = posNumber < raceData.currentPosition;
          const isCurrent = pos.isCurrent;

          let blockClass = styles.raceBlockBeaten;
          if (isAhead) blockClass = styles.raceBlockAhead;
          if (isCurrent) blockClass = styles.raceBlockCurrent;

          return (
            <div
              key={index}
              className={`${styles.raceBlock} ${blockClass} ${pos.isPersonalRecord ? styles.raceBlockPR : ""}`}
            >
              <span>{pos.value}</span>
              <span className={styles.raceBlockTooltip}>
                {pos.isCurrent ? "Jij nu" : pos.isPersonalRecord ? `PR: ${pos.value}d` : `${pos.value} dagen`}
              </span>
            </div>
          );
        })}
      </div>
      <div className={styles.racePosition}>
        <span className={styles.racePositionLabel}>
          #{raceData.currentPosition} / {raceData.totalPositions}
        </span>
        {raceData.nextTarget && (
          <span className={styles.raceNextTarget}>
            +{raceData.nextTarget.value - habit.streak} tot #{raceData.nextTarget.position}
          </span>
        )}
      </div>
    </div>
  );
}

/* ═══ Habit Form (with Battle mode + Presets) ═══ */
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
  const [battleMode, setBattleMode] = useState(habit?.battle_mode || false);
  const [battleQuestion, setBattleQuestion] = useState(habit?.battle_question || "");
  const [battleCooldown, setBattleCooldown] = useState(habit?.battle_cooldown_minutes || 10);
  const [showPresets, setShowPresets] = useState(false);

  function selectPreset(preset: typeof BATTLE_PRESETS[0]) {
    setName(preset.name);
    setIcon(preset.icon);
    setBattleMode(true);
    setBattleQuestion(preset.question);
    setShowPresets(false);
  }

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
      streak_history: habit?.streak_history || [],
      personal_record: habit?.personal_record || 0,
      battle_mode: battleMode,
      battle_question: battleMode ? (battleQuestion || null) : null,
      battle_cooldown_minutes: battleCooldown,
      battle_cooldown_end: habit?.battle_cooldown_end || null,
      battle_today: habit?.battle_today || { good: 0, bad: 0, entries: [] },
      battle_history: habit?.battle_history || {},
      category: habit?.category || "overig",
      flexibleGoal: habit?.flexibleGoal ?? true,
    });
  }

  // Group presets by category
  const presetsByCategory: Record<string, typeof BATTLE_PRESETS> = {};
  BATTLE_PRESETS.forEach((p) => {
    if (!presetsByCategory[p.category]) presetsByCategory[p.category] = [];
    presetsByCategory[p.category].push(p);
  });

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.form} onClick={(e) => e.stopPropagation()}>
        <h3>{habit ? "Gewoonte bewerken" : "Nieuwe gewoonte"}</h3>

        {/* Battle presets button */}
        {!habit && !showPresets && (
          <button
            className={styles.addHabitBtn}
            style={{ width: "100%", marginBottom: 14, padding: "10px 14px", borderRadius: 12 }}
            onClick={() => setShowPresets(true)}
          >
            &#9876; Kies uit Battle Presets
          </button>
        )}

        {/* Preset picker */}
        {showPresets && (
          <div className={styles.presetCategories}>
            {Object.entries(presetsByCategory).map(([category, presets]) => (
              <div key={category} className={styles.presetCategory}>
                <div className={styles.presetCategoryTitle}>{category}</div>
                <div className={styles.presetList}>
                  {presets.map((p) => (
                    <button
                      key={p.name}
                      className={styles.presetChip}
                      onClick={() => selectPreset(p)}
                    >
                      {p.icon} {p.name}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <button
              className={styles.cancelBtn}
              style={{ marginTop: 10, width: "100%" }}
              onClick={() => setShowPresets(false)}
            >
              Sluiten
            </button>
          </div>
        )}

        {!showPresets && (
          <>
            <input
              className={styles.formInput}
              placeholder="Naam van de gewoonte..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />

            {/* Battle mode toggle */}
            <div className={styles.formRow}>
              <div
                className={styles.battleToggle}
                onClick={() => setBattleMode(!battleMode)}
              >
                <span className={styles.battleToggleLabel}>
                  &#9876; Battle modus (meerdere check-ins per dag)
                </span>
                <div className={`${styles.battleToggleSwitch} ${battleMode ? styles.battleToggleActive : ""}`} />
              </div>
            </div>

            {battleMode && (
              <>
                <div className={styles.formRow}>
                  <label>Check-in vraag</label>
                  <input
                    className={styles.formInput}
                    placeholder="bijv. Zit je rechtop?"
                    value={battleQuestion}
                    onChange={(e) => setBattleQuestion(e.target.value)}
                  />
                </div>
                <div className={styles.formRow}>
                  <label>Pauzetijd: {battleCooldown} min</label>
                  <input
                    type="range"
                    min="1"
                    max="60"
                    value={battleCooldown}
                    onChange={(e) => setBattleCooldown(Number(e.target.value))}
                    className={styles.formInput}
                    style={{ padding: 0 }}
                  />
                </div>
              </>
            )}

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

            {!battleMode && (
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
            )}

            <div className={styles.formRow}>
              <label>Herinnering (optioneel)</label>
              <input
                type="time"
                className={styles.formInput}
                value={reminderTime}
                onChange={(e) => setReminderTime(e.target.value)}
              />
            </div>

            <div className={styles.formActions}>
              <button className={styles.cancelBtn} onClick={onClose}>Annuleren</button>
              <button className={styles.saveBtn} onClick={handleSave}>
                {habit ? "Opslaan" : "Toevoegen"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
