"use client";

import { useEffect, useState } from "react";
import {
  applyBattleCheckIn, calculateRaceData, formatCooldown, getBalanceColor, getBattleBalance,
  getCooldownRemaining, getEarnedTrophies, getNextTrophy, isBattleCooldownActive, makeHabit,
  resetBattleDayIfNeeded, toggleHabitDay, weeklyDoneCount,
} from "@/domain/habits/logic";
import { BATTLE_PRESETS, habitCategories, habitColors, habitIcons } from "@/domain/habits/presets";
import { DAY_NAMES_SHORT, dayIndexMonday, todayKey } from "@/domain/time";
import type { Habit, HabitCategory } from "@/domain/types";
import { actions } from "@/store/actions";
import { useStore } from "@/store/hooks";

type Celebration = { emoji: string; text: string };

export default function HabitsPanel() {
  const habits = useStore((s) => s.habits);
  const [editing, setEditing] = useState<Habit | "new" | null>(null);
  const [celebration, setCelebration] = useState<Celebration | null>(null);
  const [, setTick] = useState(0);

  // Tick once per second, but only while a battle cooldown is actually counting
  // down — otherwise the whole panel re-renders every second for nothing.
  const hasCooldown = habits.some((h) => h.battle_mode && !h.archived && isBattleCooldownActive(h, new Date()));
  useEffect(() => {
    if (!hasCooldown) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [hasCooldown]);

  useEffect(() => {
    if (!celebration) return;
    const id = setTimeout(() => setCelebration(null), 2200);
    return () => clearTimeout(id);
  }, [celebration]);

  const active = habits.filter((h) => !h.archived);

  return (
    <div className="panel">
      <div className="rowBetween">
        <span className="sectionTitle">Gewoontes</span>
        <button className="btn btnPrimary" onClick={() => setEditing("new")}>＋ Gewoonte</button>
      </div>

      {active.length === 0 ? (
        <div className="emptyState"><span className="ico">🔥</span><h3>Nog geen gewoontes</h3><p className="muted">Bouw je eerste routine op.</p></div>
      ) : (
        active.map((h) =>
          h.battle_mode ? (
            <BattleCard key={h.id} habit={h} onEdit={() => setEditing(h)} />
          ) : (
            <HabitCard key={h.id} habit={h} onEdit={() => setEditing(h)} onCelebrate={setCelebration} />
          ),
        )
      )}

      {celebration && (
        <div className="toast" style={{ bottom: 96 }}>
          <span style={{ fontSize: 22 }}>{celebration.emoji}</span> {celebration.text}
        </div>
      )}
      {editing && <HabitForm habit={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function HabitCard({ habit, onEdit, onCelebrate }: { habit: Habit; onEdit: () => void; onCelebrate: (c: Celebration) => void }) {
  const today = dayIndexMonday(new Date());
  const done = weeklyDoneCount(habit);
  const trophies = getEarnedTrophies(habit.streak);
  const next = getNextTrophy(habit.streak);
  const race = calculateRaceData(habit);
  const pr = race.positions[0]?.value || habit.streak || 1;

  const toggle = (idx: number) => {
    const res = toggleHabitDay(habit, idx, new Date());
    actions.saveHabit(res.habit);
    if (idx === today && res.habit.weekly[idx]) actions.recordHabitDone(habit.id);
    if (res.trophyEarned) onCelebrate({ emoji: res.trophyEarned.emoji, text: `${res.trophyEarned.name}-trofee!` });
    else if (res.milestoneReached) onCelebrate({ emoji: "🎉", text: `${res.milestoneReached} dagen!` });
  };

  return (
    <div className="card stack">
      <div className="rowBetween">
        <div className="rowGap">
          <span style={{ fontSize: 24 }}>{habit.icon}</span>
          <div>
            <div style={{ fontWeight: 700 }}>{habit.name}</div>
            <div className="muted3">{habitCategories[habit.category].icon} {habitCategories[habit.category].label}</div>
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 20, fontWeight: 700 }}>🔥 {habit.streak}</div>
          <div className="muted3">record {habit.personal_record}</div>
        </div>
      </div>

      <div className="rowGap" style={{ justifyContent: "space-between" }}>
        {DAY_NAMES_SHORT.map((d, i) => (
          <button
            key={i}
            onClick={() => toggle(i)}
            title={d}
            style={{
              width: 34, height: 34, borderRadius: 10, cursor: "pointer", fontSize: 11, fontWeight: 700,
              border: i === today ? `2px solid ${habit.color}` : "1px solid var(--border)",
              background: habit.weekly[i] ? habit.color : "var(--surface2)",
              color: habit.weekly[i] ? "#fff" : "var(--text3)",
            }}
          >
            {d}
          </button>
        ))}
      </div>

      <div>
        <div className="rowBetween muted3"><span>Weekdoel</span><span>{done}/{habit.goal}</span></div>
        <div className="progress" style={{ marginTop: 4 }}><span style={{ width: `${Math.min(100, (done / habit.goal) * 100)}%` }} /></div>
      </div>

      {(trophies.length > 0 || next) && (
        <div className="rowGap" style={{ flexWrap: "wrap", gap: 6 }}>
          {trophies.map((t) => <span key={t.level} className="badge">{t.emoji} {t.name}</span>)}
          {next && <span className="muted3">nog {next.requiredDays - habit.streak} dagen → {next.emoji}</span>}
        </div>
      )}

      {/* Racer */}
      <div className="stack" style={{ gap: 4 }}>
        <span className="muted3">🏁 Jouw records</span>
        {race.positions.slice(0, 4).map((p, i) => (
          <div key={i} className="rowGap" style={{ fontSize: 11 }}>
            <span style={{ width: 28, color: p.isCurrent ? "var(--accent)" : "var(--text3)" }}>{p.label}</span>
            <div className="progress" style={{ flex: 1 }}>
              <span style={{ width: `${Math.max(6, (p.value / pr) * 100)}%`, background: p.isCurrent ? "linear-gradient(90deg,var(--accent),var(--accent2))" : "var(--surface2)" }} />
            </div>
            {p.isPersonalRecord && <span>👑</span>}
          </div>
        ))}
      </div>

      <div className="rowGap" style={{ justifyContent: "flex-end" }}>
        <button className="btn btnGhost" style={{ padding: "6px 10px", fontSize: 13 }} onClick={onEdit}>Bewerk</button>
      </div>
    </div>
  );
}

function BattleCard({ habit, onEdit }: { habit: Habit; onEdit: () => void }) {
  // battle_today is only rolled over on a check-in; without one it can still
  // hold yesterday's counts. Apply the (pure) rollover for display only.
  const view = resetBattleDayIfNeeded(habit, new Date());
  const balance = getBattleBalance(view.battle_today);
  const onCooldown = isBattleCooldownActive(habit, new Date());
  const remaining = getCooldownRemaining(habit, new Date());

  const checkIn = (result: "good" | "bad") => {
    if (isBattleCooldownActive(habit, new Date())) return;
    actions.saveHabit(applyBattleCheckIn(habit, result, new Date()));
    if (result === "good") actions.recordHabitDone(habit.id);
  };

  const last7 = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const key = todayKey(d);
    const day = key === todayKey(new Date()) ? view.battle_today : view.battle_history[key];
    return { key, balance: day ? day.good - day.bad : null };
  });

  return (
    <div className="card stack">
      <div className="rowBetween">
        <div className="rowGap"><span style={{ fontSize: 24 }}>{habit.icon}</span><strong>{habit.name}</strong></div>
        <span className="badge">⚔️ streak {habit.streak}</span>
      </div>
      <p className="muted">{habit.battle_question}</p>
      <div className="rowGap" style={{ justifyContent: "center", gap: 18 }}>
        <span style={{ color: "#22c55e", fontWeight: 700 }}>👍 {view.battle_today.good}</span>
        <span style={{ color: getBalanceColor(balance), fontWeight: 700 }}>{balance >= 0 ? "+" : ""}{balance}</span>
        <span style={{ color: "#ef4444", fontWeight: 700 }}>👎 {view.battle_today.bad}</span>
      </div>
      {onCooldown ? (
        <button className="btn btnBlock" disabled>⏳ Cooldown {formatCooldown(remaining)}</button>
      ) : (
        <div className="rowGap">
          <button className="btn btnBlock" style={{ background: "rgba(34,197,94,0.15)", borderColor: "rgba(34,197,94,0.4)", color: "#22c55e" }} onClick={() => checkIn("good")}>👍 Goed</button>
          <button className="btn btnBlock" style={{ background: "rgba(239,68,68,0.12)", borderColor: "rgba(239,68,68,0.4)", color: "#ef4444" }} onClick={() => checkIn("bad")}>👎 Mis</button>
        </div>
      )}
      <div className="rowGap" style={{ justifyContent: "space-between" }}>
        {last7.map((d) => (
          <div key={d.key} title={d.key} style={{ flex: 1, height: 8, borderRadius: 4, background: d.balance == null ? "var(--surface2)" : getBalanceColor(d.balance) }} />
        ))}
      </div>
      <div className="rowGap" style={{ justifyContent: "flex-end" }}>
        <button className="btn btnGhost" style={{ padding: "6px 10px", fontSize: 13 }} onClick={onEdit}>Bewerk</button>
      </div>
    </div>
  );
}

function HabitForm({ habit, onClose }: { habit: Habit | null; onClose: () => void }) {
  const [name, setName] = useState(habit?.name ?? "");
  const [icon, setIcon] = useState(habit?.icon ?? habitIcons[0]);
  const [color, setColor] = useState(habit?.color ?? habitColors[0]);
  const [category, setCategory] = useState<HabitCategory>(habit?.category ?? "overig");
  const [battle, setBattle] = useState(habit?.battle_mode ?? false);
  const [question, setQuestion] = useState(habit?.battle_question ?? "");
  const [cooldown, setCooldown] = useState(habit?.battle_cooldown_minutes ?? 10);
  const [goal, setGoal] = useState(habit?.goal ?? 5);
  const [scheduled, setScheduled] = useState(habit?.scheduled_time ?? "");
  const [reminder, setReminder] = useState(habit?.reminder_time ?? "");

  const save = () => {
    if (!name.trim()) return;
    const base = {
      name: name.trim(), icon, color, category,
      battle_mode: battle,
      battle_question: battle ? question || "Lukt het?" : null,
      battle_cooldown_minutes: cooldown,
      goal, scheduled_time: scheduled || null, reminder_time: reminder || null,
    };
    if (habit) actions.saveHabit({ ...habit, ...base });
    else actions.saveHabit(makeHabit(base));
    onClose();
  };

  return (
    <div className="modalOverlay" onClick={onClose}>
      <div className="modal stack" onClick={(e) => e.stopPropagation()}>
        <div className="rowBetween">
          <strong style={{ fontSize: 17 }}>{habit ? "Gewoonte bewerken" : "Nieuwe gewoonte"}</strong>
          <button className="iconBtn" onClick={onClose}>✕</button>
        </div>
        <div className="field"><label>Naam</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></div>

        <div className="field"><label>Icoon</label>
          <div className="chipRow">
            {habitIcons.map((ic) => (
              <button key={ic} className={`chip${icon === ic ? " active" : ""}`} style={{ fontSize: 18, padding: "6px 10px" }} onClick={() => setIcon(ic)}>{ic}</button>
            ))}
          </div>
        </div>
        <div className="field"><label>Kleur</label>
          <div className="rowGap" style={{ flexWrap: "wrap" }}>
            {habitColors.map((c) => (
              <button key={c} onClick={() => setColor(c)} style={{ width: 28, height: 28, borderRadius: "50%", background: c, border: color === c ? "3px solid var(--text)" : "1px solid var(--border)", cursor: "pointer" }} />
            ))}
          </div>
        </div>
        <div className="field"><label>Categorie</label>
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value as HabitCategory)}>
            {(Object.keys(habitCategories) as HabitCategory[]).map((c) => <option key={c} value={c}>{habitCategories[c].label}</option>)}
          </select>
        </div>

        <label className="rowGap" style={{ cursor: "pointer" }}>
          <input type="checkbox" checked={battle} onChange={(e) => setBattle(e.target.checked)} /> Battle-modus (micro check-ins)
        </label>

        {battle ? (
          <>
            <div className="field"><label>Check-in vraag</label><input className="input" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Zit je rechtop?" /></div>
            <div className="field"><label>Cooldown: {cooldown} min</label><input type="range" min={1} max={60} value={cooldown} onChange={(e) => setCooldown(Number(e.target.value))} /></div>
            <div className="field"><label>Voorbeelden</label>
              <div className="chipRow">
                {BATTLE_PRESETS.slice(0, 10).map((p) => (
                  <button key={p.name} className="chip" style={{ fontSize: 12 }} onClick={() => { setName(p.name); setIcon(p.icon); setQuestion(p.question); }}>{p.icon} {p.name}</button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="field"><label>Weekdoel: {goal}× per week</label><input type="range" min={1} max={7} value={goal} onChange={(e) => setGoal(Number(e.target.value))} /></div>
            <div className="grid2">
              <div className="field"><label>Gepland</label><input className="input" type="time" value={scheduled} onChange={(e) => setScheduled(e.target.value)} /></div>
              <div className="field"><label>Herinnering</label><input className="input" type="time" value={reminder} onChange={(e) => setReminder(e.target.value)} /></div>
            </div>
          </>
        )}

        <div className="rowGap">
          {habit && <button className="btn btnDanger" onClick={() => { actions.deleteHabit(habit.id); onClose(); }}>Verwijder</button>}
          <button className="btn btnPrimary btnBlock" onClick={save}>Opslaan</button>
        </div>
      </div>
    </div>
  );
}
