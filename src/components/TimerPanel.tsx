"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { makeId } from "@/domain/ids";
import { dayIndexMonday } from "@/domain/time";
import { sendNotification } from "@/lib/notifications";
import { actions } from "@/store/actions";
import { useStore } from "@/store/hooks";

export type PrimedTimer = { minutes: number; label: string; taskId: string | null };

const PRESETS = [5, 15, 25, 45, 60];
const POMODORO_FOCUS = 25;
const POMODORO_BREAK = 5;
const POMODORO_LONG = 15;

function fmt(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function TimerPanel({ primed, onConsumed }: { primed?: PrimedTimer | null; onConsumed?: () => void }) {
  const tasks = useStore((s) => s.tasks);
  const sessions = useStore((s) => s.timerSessions);

  const [pomodoro, setPomodoro] = useState(false);
  const [duration, setDuration] = useState(25);
  const [left, setLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [isBreak, setIsBreak] = useState(false);
  const [cycles, setCycles] = useState(0);
  const [label, setLabel] = useState<string>("");
  const [taskId, setTaskId] = useState<string | null>(null);

  const setTimer = useCallback((min: number, br: boolean) => {
    setDuration(min);
    setLeft(min * 60);
    setIsBreak(br);
  }, []);

  // Handoff from the "Nu" assistant.
  useEffect(() => {
    if (!primed) return;
    setPomodoro(false);
    setLabel(primed.label);
    setTaskId(primed.taskId);
    setTimer(primed.minutes, false);
    setRunning(true);
    onConsumed?.();
  }, [primed, onConsumed, setTimer]);

  const complete = useCallback(() => {
    setRunning(false);
    if (!isBreak) {
      actions.addTimerSession({
        id: makeId("timer"),
        mode: pomodoro ? "pomodoro" : "focus",
        minutes: duration,
        taskId,
        label: label || null,
        completedAt: new Date().toISOString(),
      });
      sendNotification("Klaar! 🎉", label ? `"${label}" afgerond` : "Sessie afgerond");
      if (pomodoro) {
        const next = cycles + 1;
        setCycles(next);
        const longBreak = next % 4 === 0;
        setTimer(longBreak ? POMODORO_LONG : POMODORO_BREAK, true);
        setRunning(true);
        return;
      }
    } else {
      sendNotification("Pauze voorbij", "Klaar voor de volgende sessie?");
      setTimer(POMODORO_FOCUS, false);
    }
  }, [isBreak, pomodoro, duration, taskId, label, cycles, setTimer]);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setLeft((v) => {
        if (v <= 1) {
          clearInterval(id);
          complete();
          return 0;
        }
        return v - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running, complete]);

  const togglePomodoro = (on: boolean) => {
    setPomodoro(on);
    setRunning(false);
    setCycles(0);
    setTimer(on ? POMODORO_FOCUS : 25, false);
  };

  const total = duration * 60;
  const progress = total > 0 ? 1 - left / total : 0;
  const R = 86;
  const C = 2 * Math.PI * R;

  // Stats
  const now = new Date();
  const todayStr = now.toDateString();
  const monday = new Date(now);
  monday.setDate(now.getDate() - dayIndexMonday(now));
  monday.setHours(0, 0, 0, 0);
  const today = sessions.filter((s) => new Date(s.completedAt).toDateString() === todayStr);
  const week = sessions.filter((s) => new Date(s.completedAt) >= monday);
  const sum = (arr: typeof sessions) => arr.reduce((m, s) => m + s.minutes, 0);

  return (
    <div className="panel">
      <div className="chipRow">
        <button className={`chip${!pomodoro ? " active" : ""}`} onClick={() => togglePomodoro(false)}>Vrije timer</button>
        <button className={`chip${pomodoro ? " active" : ""}`} onClick={() => togglePomodoro(true)}>Pomodoro</button>
      </div>

      {!pomodoro && !running && (
        <div className="chipRow">
          {PRESETS.map((p) => (
            <button key={p} className={`chip${duration === p && !isBreak ? " active" : ""}`} onClick={() => setTimer(p, false)}>
              {p}m
            </button>
          ))}
        </div>
      )}

      <div className="card" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, paddingTop: 24, paddingBottom: 24 }}>
        <div style={{ position: "relative", width: 200, height: 200 }}>
          <svg width="200" height="200" style={{ transform: "rotate(-90deg)" }}>
            <circle cx="100" cy="100" r={R} fill="none" stroke="var(--surface2)" strokeWidth="12" />
            <circle
              cx="100" cy="100" r={R} fill="none"
              stroke={isBreak ? "var(--accent3)" : "var(--accent)"}
              strokeWidth="12" strokeLinecap="round"
              strokeDasharray={C} strokeDashoffset={C * (1 - progress)}
              style={{ transition: "stroke-dashoffset 0.5s linear" }}
            />
          </svg>
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
            <div style={{ fontSize: 40, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{fmt(left)}</div>
            <div className="muted3">{isBreak ? "Pauze" : pomodoro ? `Focus · ronde ${cycles + 1}` : "Focus"}</div>
          </div>
        </div>
        {label && <div className="badge">🎯 {label}</div>}
        <div className="rowGap">
          <button className="btn btnPrimary" onClick={() => setRunning((r) => !r)} style={{ minWidth: 110 }}>
            {running ? "⏸ Pauze" : "▶ Start"}
          </button>
          <button className="btn" onClick={() => { setRunning(false); setTimer(duration, isBreak); }}>↺ Reset</button>
        </div>
      </div>

      {!pomodoro && (
        <div className="field">
          <label>Koppel aan taak (optioneel)</label>
          <select className="select" value={taskId ?? ""} onChange={(e) => { setTaskId(e.target.value || null); const t = tasks.find((x) => x.id === e.target.value); setLabel(t ? t.title : ""); }}>
            <option value="">— Geen —</option>
            {tasks.filter((t) => !t.completed).map((t) => (
              <option key={t.id} value={t.id}>{t.title}</option>
            ))}
          </select>
        </div>
      )}

      <div className="card stack">
        <span className="sectionTitle">Statistieken</span>
        <div className="grid2">
          <Stat label="Vandaag" value={`${sum(today)} min`} sub={`${today.length} sessies`} />
          <Stat label="Deze week" value={`${sum(week)} min`} sub={`${week.length} sessies`} />
        </div>
        {sessions.length > 0 && (
          <div className="stack" style={{ gap: 6 }}>
            {sessions.slice(-5).reverse().map((s) => (
              <div key={s.id} className="rowBetween muted" style={{ fontSize: 13 }}>
                <span>{s.label || (s.mode === "pomodoro" ? "Pomodoro" : "Focus")}</span>
                <span className="muted3">{s.minutes} min</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="card tight" style={{ textAlign: "center" }}>
      <div className="muted3">{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, margin: "2px 0" }}>{value}</div>
      <div className="muted3">{sub}</div>
    </div>
  );
}
