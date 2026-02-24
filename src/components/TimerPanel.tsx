"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import type { Task } from "@/data/tasks";
import styles from "./TimerPanel.module.css";

const CIRCUMFERENCE = 2 * Math.PI * 110;
const POMODORO_WORK = 25;
const POMODORO_BREAK = 5;
const POMODORO_LONG_BREAK = 15;

const BREAK_SUGGESTIONS = [
  "🧘 Doe 5 diepe ademhalingen",
  "🙆 Rek je armen en schouders uit",
  "👀 Kijk 20 seconden naar iets op 6m afstand (20-20-20 regel)",
  "🚶 Loop even naar buiten voor frisse lucht",
  "💧 Drink een glas water",
  "🎵 Luister naar een rustig nummer",
  "🙂 Doe een korte body scan",
  "🌿 Kijk even naar buiten",
  "✋ Schud je handen en polsen los",
  "🫁 Buikademhaling: 4 tellen in, 7 tellen vast, 8 tellen uit",
  "🧠 Sluit je ogen en denk aan iets positiefs",
  "💪 Doe 10 squats of stretches",
];

function pickRandomSuggestions(count: number): string[] {
  const shuffled = [...BREAK_SUGGESTIONS].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, count);
}

type TimerSession = {
  id: string;
  duration: number;
  taskName: string | null;
  completed: boolean;
  mode: "focus" | "break";
  date: string;
};

type Props = {
  active: boolean;
  tasks: Task[];
};

export default function TimerPanel({ active, tasks }: Props) {
  const [selectedMinutes, setSelectedMinutes] = useState(25);
  const [seconds, setSeconds] = useState(25 * 60);
  const [total, setTotal] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [label, setLabel] = useState("Focus tijd");
  const [context, setContext] = useState("Selecteer een timer en start je focus sessie.");

  const [pomodoroMode, setPomodoroMode] = useState(false);
  const [pomodoroPhase, setPomodoroPhase] = useState<"work" | "break" | "longbreak">("work");
  const [pomodoroCount, setPomodoroCount] = useState(0);

  const [linkedTask, setLinkedTask] = useState<Task | null>(null);
  const [showTaskPicker, setShowTaskPicker] = useState(false);

  const [sessions, setSessions] = useState<TimerSession[]>([]);
  const [showStats, setShowStats] = useState(false);

  const [breakSuggestions, setBreakSuggestions] = useState<string[]>([]);

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const isBreakPhase = pomodoroMode && (pomodoroPhase === "break" || pomodoroPhase === "longbreak");

  const clearTimer = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearTimer();
  }, [clearTimer]);

  function selectPreset(mins: number) {
    clearTimer();
    setSelectedMinutes(mins);
    setSeconds(mins * 60);
    setTotal(mins * 60);
    setRunning(false);
    setPomodoroMode(false);
    setLabel("Focus tijd");
    setBreakSuggestions([]);
  }

  function startPomodoro() {
    clearTimer();
    setPomodoroMode(true);
    setPomodoroPhase("work");
    setPomodoroCount(0);
    const mins = POMODORO_WORK;
    setSelectedMinutes(mins);
    setSeconds(mins * 60);
    setTotal(mins * 60);
    setRunning(false);
    setLabel("Pomodoro - Focus");
    setContext(`25 min focus, dan 5 min pauze. ${linkedTask ? `Taak: ${linkedTask.title}` : "Selecteer optioneel een taak."}`);
    setBreakSuggestions([]);
  }

  const handleTimerEnd = useCallback(() => {
    clearTimer();
    setRunning(false);

    const newSession: TimerSession = {
      id: `session-${Date.now()}`,
      duration: selectedMinutes,
      taskName: linkedTask?.title || null,
      completed: true,
      mode: pomodoroPhase === "work" ? "focus" : "break",
      date: new Date().toISOString(),
    };
    setSessions((prev) => [...prev, newSession]);

    if (pomodoroMode) {
      if (pomodoroPhase === "work") {
        const newCount = pomodoroCount + 1;
        setPomodoroCount(newCount);
        if (newCount % 4 === 0) {
          setPomodoroPhase("longbreak");
          const mins = POMODORO_LONG_BREAK;
          setSeconds(mins * 60);
          setTotal(mins * 60);
          setSelectedMinutes(mins);
          setLabel("Pomodoro - Lange pauze");
          setContext(`Goed gedaan! ${newCount} sessies voltooid. Neem ${mins} min pauze.`);
          setBreakSuggestions(pickRandomSuggestions(3));
        } else {
          setPomodoroPhase("break");
          const mins = POMODORO_BREAK;
          setSeconds(mins * 60);
          setTotal(mins * 60);
          setSelectedMinutes(mins);
          setLabel("Pomodoro - Pauze");
          setContext(`Sessie ${newCount} voltooid! Neem ${mins} min pauze.`);
          setBreakSuggestions(pickRandomSuggestions(2));
        }
      } else {
        setPomodoroPhase("work");
        const mins = POMODORO_WORK;
        setSeconds(mins * 60);
        setTotal(mins * 60);
        setSelectedMinutes(mins);
        setLabel("Pomodoro - Focus");
        setContext("Pauze voorbij! Klaar voor de volgende focus sessie?");
        setBreakSuggestions([]);
      }
    } else {
      setLabel("Tijd is om!");
      setContext("Goed gedaan! Klaar voor de volgende activiteit?");
      setBreakSuggestions([]);
    }
  }, [clearTimer, selectedMinutes, linkedTask, pomodoroMode, pomodoroPhase, pomodoroCount]);

  function toggleTimer() {
    if (running) {
      clearTimer();
      setRunning(false);
    } else {
      if (seconds <= 0) {
        selectPreset(25);
        return;
      }
      setRunning(true);
      intervalRef.current = setInterval(() => {
        setSeconds((prev) => {
          if (prev <= 1) {
            handleTimerEnd();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
  }

  function resetTimer() {
    clearTimer();
    setRunning(false);
    setSeconds(selectedMinutes * 60);
    setTotal(selectedMinutes * 60);
    if (pomodoroMode) {
      setLabel(pomodoroPhase === "work" ? "Pomodoro - Focus" : "Pomodoro - Pauze");
    } else {
      setLabel("Focus tijd");
    }
    setContext("Timer gereset. Klaar wanneer jij dat bent.");
    setBreakSuggestions([]);
  }

  const mins = String(Math.floor(seconds / 60)).padStart(2, "0");
  const secs = String(seconds % 60).padStart(2, "0");
  const progress = total > 0 ? seconds / total : 0;
  const dashOffset = CIRCUMFERENCE * (1 - progress);

  const todaySessions = sessions.filter((s) => {
    const d = new Date(s.date);
    const t = new Date();
    return d.toDateString() === t.toDateString() && s.mode === "focus";
  });
  const todayMinutes = todaySessions.reduce((acc, s) => acc + s.duration, 0);
  const weekSessions = sessions.filter((s) => {
    const d = new Date(s.date);
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 86400000);
    return d >= weekAgo && s.mode === "focus";
  });
  const weekMinutes = weekSessions.reduce((acc, s) => acc + s.duration, 0);

  const activeTasks = tasks.filter((t) => !t.completed);

  return (
    <div className={`${styles.panel} ${active ? styles.active : ""}`}>
      <div className={styles.timerContainer}>
        <div className={styles.modeSelect}>
          <button
            className={`${styles.modeBtn} ${!pomodoroMode && !showStats ? styles.modeActive : ""}`}
            onClick={() => { setPomodoroMode(false); setShowStats(false); selectPreset(25); }}
          >
            Vrije timer
          </button>
          <button
            className={`${styles.modeBtn} ${pomodoroMode && !showStats ? styles.modeActive : ""}`}
            onClick={() => { setShowStats(false); startPomodoro(); }}
          >
            Pomodoro
          </button>
          <button
            className={`${styles.modeBtn} ${showStats ? styles.modeActive : ""}`}
            onClick={() => setShowStats(!showStats)}
          >
            Stats
          </button>
        </div>

        {!pomodoroMode && !showStats && (
          <div className={styles.timerPresets}>
            {[5, 15, 25, 45, 60].map((p) => (
              <div
                key={p}
                className={`${styles.timerPreset} ${selectedMinutes === p ? styles.presetActive : ""}`}
                onClick={() => selectPreset(p)}
              >
                {p} min
              </div>
            ))}
          </div>
        )}

        {pomodoroMode && !showStats && (
          <div className={styles.pomodoroInfo}>
            <span className={styles.pomodoroCount}>Sessie {pomodoroCount + 1}</span>
            <span className={styles.pomodoroDot} style={{
              background: pomodoroPhase === "work" ? "var(--accent)" : "var(--accent3)"
            }} />
            <span>{pomodoroPhase === "work" ? "Focus" : "Pauze"}</span>
          </div>
        )}

        {showStats ? (
          <div className={styles.statsContainer}>
            <div className={styles.statGrid}>
              <div className={styles.statCard}>
                <div className={styles.statValue} style={{ color: "var(--accent)" }}>{todayMinutes}</div>
                <div className={styles.statLabel}>min vandaag</div>
              </div>
              <div className={styles.statCard}>
                <div className={styles.statValue} style={{ color: "var(--accent3)" }}>{todaySessions.length}</div>
                <div className={styles.statLabel}>sessies vandaag</div>
              </div>
              <div className={styles.statCard}>
                <div className={styles.statValue} style={{ color: "var(--accent2)" }}>{weekMinutes}</div>
                <div className={styles.statLabel}>min deze week</div>
              </div>
              <div className={styles.statCard}>
                <div className={styles.statValue} style={{ color: "#ffd93d" }}>{weekSessions.length}</div>
                <div className={styles.statLabel}>sessies deze week</div>
              </div>
            </div>
            {sessions.length > 0 && (
              <div className={styles.sessionHistory}>
                <h4>Recente sessies</h4>
                {sessions.slice(-5).reverse().map((s) => (
                  <div key={s.id} className={styles.sessionItem}>
                    <span>{"\u{1F3AF}"}</span>
                    <span>{s.duration} min</span>
                    {s.taskName && <span className={styles.sessionTask}>{s.taskName}</span>}
                    <span className={styles.sessionTime}>
                      {new Date(s.date).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {sessions.length === 0 && (
              <div className={styles.emptyStats}>Nog geen sessies voltooid. Start je eerste timer!</div>
            )}
          </div>
        ) : (
          <>
            <div className={styles.timerDisplay}>
              <svg viewBox="0 0 228 228">
                <defs>
                  <linearGradient id="timer-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="var(--accent)" />
                    <stop offset="100%" stopColor="var(--accent2)" />
                  </linearGradient>
                </defs>
                <circle className={styles.timerCircleBg} cx="114" cy="114" r="110" />
                <circle
                  className={styles.timerCircleProgress}
                  cx="114" cy="114" r="110"
                  style={{ strokeDasharray: CIRCUMFERENCE, strokeDashoffset: dashOffset }}
                />
              </svg>
              <div className={styles.timerTime}>{mins}:{secs}</div>
              <div className={styles.timerLabel}>{label}</div>
            </div>

            <div className={styles.timerControls}>
              <button className={`${styles.timerBtn} ${styles.secondary}`} onClick={resetTimer}>
                &#8634;
              </button>
              <button className={`${styles.timerBtn} ${styles.primary}`} onClick={toggleTimer}>
                {running ? "\u23F8" : "\u25B6"}
              </button>
            </div>

            {linkedTask ? (
              <div className={styles.linkedTask} onClick={() => setShowTaskPicker(true)}>
                <span>{"\u{1F3AF}"}</span> {linkedTask.title}
                <button className={styles.unlinkBtn} onClick={(e) => { e.stopPropagation(); setLinkedTask(null); }}>&#10005;</button>
              </div>
            ) : (
              <button className={styles.linkTaskBtn} onClick={() => setShowTaskPicker(true)}>
                {"\u{1F517}"} Koppel aan taak
              </button>
            )}

            <div className={styles.timerContext}>{context}</div>

            {isBreakPhase && breakSuggestions.length > 0 && (
              <div className={styles.breakSuggestions}>
                {breakSuggestions.map((suggestion, index) => (
                  <div key={index} className={styles.breakSuggestion}>
                    {suggestion}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {showTaskPicker && (
        <div className={styles.taskPickerOverlay} onClick={() => setShowTaskPicker(false)}>
          <div className={styles.taskPicker} onClick={(e) => e.stopPropagation()}>
            <h4>Kies een taak</h4>
            {activeTasks.length === 0 && <p className={styles.noTasks}>Geen actieve taken</p>}
            {activeTasks.map((t) => (
              <div
                key={t.id}
                className={styles.taskPickerItem}
                onClick={() => { setLinkedTask(t); setShowTaskPicker(false); }}
              >
                {t.title}
              </div>
            ))}
            <button className={styles.taskPickerClose} onClick={() => setShowTaskPicker(false)}>
              Sluiten
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
