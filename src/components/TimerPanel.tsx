"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import styles from "./TimerPanel.module.css";

const presets = [5, 15, 25, 45, 60];
const CIRCUMFERENCE = 2 * Math.PI * 110;

type Props = { active: boolean };

export default function TimerPanel({ active }: Props) {
  const [selectedMinutes, setSelectedMinutes] = useState(5);
  const [seconds, setSeconds] = useState(300);
  const [total, setTotal] = useState(300);
  const [running, setRunning] = useState(false);
  const [label, setLabel] = useState("Ontspannen");
  const [context, setContext] = useState(
    "Neem even pauze. Orbit laat je weten wanneer het tijd is voor je volgende activiteit."
  );
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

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
    setLabel("Ontspannen");
  }

  function toggleTimer() {
    if (running) {
      clearTimer();
      setRunning(false);
    } else {
      if (seconds <= 0) {
        selectPreset(5);
        return;
      }
      setRunning(true);
      intervalRef.current = setInterval(() => {
        setSeconds((prev) => {
          if (prev <= 1) {
            clearTimer();
            setRunning(false);
            setLabel("Tijd is om!");
            setContext("Goed gedaan! Klaar voor de volgende activiteit?");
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
    setLabel("Ontspannen");
    setContext(
      "Neem even pauze. Orbit laat je weten wanneer het tijd is voor je volgende activiteit."
    );
  }

  const mins = String(Math.floor(seconds / 60)).padStart(2, "0");
  const secs = String(seconds % 60).padStart(2, "0");
  const progress = total > 0 ? seconds / total : 0;
  const dashOffset = CIRCUMFERENCE * (1 - progress);

  return (
    <div className={`${styles.panel} ${active ? styles.active : ""}`}>
      <div className={styles.timerContainer}>
        <div className={styles.timerPresets}>
          {presets.map((p) => (
            <div
              key={p}
              className={`${styles.timerPreset} ${selectedMinutes === p ? styles.presetActive : ""}`}
              onClick={() => selectPreset(p)}
            >
              {p} min
            </div>
          ))}
        </div>

        <div className={styles.timerDisplay}>
          <svg viewBox="0 0 228 228">
            <defs>
              <linearGradient
                id="timer-gradient"
                x1="0%"
                y1="0%"
                x2="100%"
                y2="100%"
              >
                <stop offset="0%" stopColor="var(--accent)" />
                <stop offset="100%" stopColor="var(--accent2)" />
              </linearGradient>
            </defs>
            <circle
              className={styles.timerCircleBg}
              cx="114"
              cy="114"
              r="110"
            />
            <circle
              className={styles.timerCircleProgress}
              cx="114"
              cy="114"
              r="110"
              style={{
                strokeDasharray: CIRCUMFERENCE,
                strokeDashoffset: dashOffset,
              }}
            />
          </svg>
          <div className={styles.timerTime}>
            {mins}:{secs}
          </div>
          <div className={styles.timerLabel}>{label}</div>
        </div>

        <div className={styles.timerControls}>
          <button
            className={`${styles.timerBtn} ${styles.secondary}`}
            onClick={resetTimer}
          >
            &#8634;
          </button>
          <button
            className={`${styles.timerBtn} ${styles.primary}`}
            onClick={toggleTimer}
          >
            {running ? "\u23F8" : "\u25B6"}
          </button>
        </div>

        <div className={styles.timerContext}>{context}</div>
      </div>
    </div>
  );
}
