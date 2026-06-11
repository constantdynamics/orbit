"use client";

import { resetBattleDayIfNeeded } from "@/domain/habits/logic";
import { dayIndexMonday, todayKey } from "@/domain/time";
import { useStore } from "@/store/hooks";

export default function InsightsPanel() {
  const state = useStore((s) => s);
  const now = new Date();
  const today = todayKey(now);
  const todayIdx = dayIndexMonday(now);

  const activeHabits = state.habits.filter((h) => !h.archived);
  const habitsDoneToday = activeHabits.filter((h) =>
    // resetBattleDayIfNeeded: battle_today may still hold yesterday's counts
    // until the next check-in — don't count those as "done today".
    h.battle_mode ? resetBattleDayIfNeeded(h, now).battle_today.good > 0 : h.weekly[todayIdx],
  ).length;
  // Compare via todayKey (local date); `e.at` is a UTC ISO string, so a prefix
  // match would use the UTC day instead of the local one.
  const tasksDoneToday = state.history.filter((e) => e.type === "task_done" && todayKey(new Date(e.at)) === today).length;
  const avgStreak = activeHabits.length ? activeHabits.reduce((m, h) => m + h.streak, 0) / activeHabits.length : 0;
  const focusToday = state.timerSessions
    .filter((s) => todayKey(new Date(s.completedAt)) === today)
    .reduce((m, s) => m + s.minutes, 0);

  const score = Math.round(
    (Math.min(1, tasksDoneToday / 5) * 0.35 +
      Math.min(1, activeHabits.length ? habitsDoneToday / activeHabits.length : 0) * 0.3 +
      Math.min(1, avgStreak / 14) * 0.2 +
      Math.min(1, focusToday / 60) * 0.15) *
      100,
  );

  // Activity by hour (from history)
  const byHour = new Array(24).fill(0) as number[];
  for (const e of state.history) {
    const h = new Date(e.at).getHours();
    if (!Number.isNaN(h)) byHour[h]++;
  }
  const hours = Array.from({ length: 17 }, (_, i) => i + 6); // 6..22
  const maxHour = Math.max(1, ...hours.map((h) => byHour[h]));

  const R = 70;
  const C = 2 * Math.PI * R;

  const insights: string[] = [];
  if (avgStreak >= 7) insights.push(`🔥 Sterke streaks (gemiddeld ${avgStreak.toFixed(0)} dagen) — blijf zo doorgaan.`);
  if (focusToday > 0) insights.push(`🎯 ${focusToday} minuten focus vandaag.`);
  if (tasksDoneToday === 0) insights.push("📝 Nog geen taken afgerond vandaag — begin met een kleine.");
  if (insights.length === 0) insights.push("✨ Voeg taken en gewoontes toe om inzichten te zien.");

  return (
    <div className="panel">
      <div className="card" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, paddingTop: 22, paddingBottom: 22 }}>
        <span className="sectionTitle">Productiviteitsscore</span>
        <div style={{ position: "relative", width: 160, height: 160 }}>
          <svg width="160" height="160" style={{ transform: "rotate(-90deg)" }}>
            <circle cx="80" cy="80" r={R} fill="none" stroke="var(--surface2)" strokeWidth="12" />
            <circle cx="80" cy="80" r={R} fill="none" stroke="var(--accent)" strokeWidth="12" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - score / 100)} style={{ transition: "stroke-dashoffset 0.6s ease" }} />
          </svg>
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 36, fontWeight: 700 }}>{score}</div>
        </div>
      </div>

      <div className="grid2">
        <StatCard label="Taken vandaag" value={`${tasksDoneToday}`} />
        <StatCard label="Gewoontes" value={`${habitsDoneToday}/${activeHabits.length}`} />
        <StatCard label="Gem. streak" value={`${avgStreak.toFixed(0)}d`} />
        <StatCard label="Focus" value={`${focusToday}m`} />
      </div>

      <div className="card stack">
        <span className="sectionTitle">Activiteit per uur</span>
        <div className="rowGap" style={{ alignItems: "flex-end", height: 80, gap: 3 }}>
          {hours.map((h) => (
            <div key={h} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
              <div style={{ width: "100%", height: `${(byHour[h] / maxHour) * 64}px`, minHeight: 2, background: "linear-gradient(180deg,var(--accent),var(--accent2))", borderRadius: 3 }} />
              {h % 4 === 0 && <span style={{ fontSize: 8, color: "var(--text3)" }}>{h}</span>}
            </div>
          ))}
        </div>
      </div>

      <div className="card stack">
        <span className="sectionTitle">Inzichten</span>
        {insights.map((t, i) => <p key={i} className="muted">{t}</p>)}
      </div>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="card tight" style={{ textAlign: "center" }}>
      <div style={{ fontSize: 24, fontWeight: 700 }}>{value}</div>
      <div className="muted3">{label}</div>
    </div>
  );
}
