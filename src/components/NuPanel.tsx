"use client";

import { useCallback, useEffect, useState } from "react";
import { buildUserContext } from "@/domain/engine/context";
import { recommend } from "@/domain/engine/recommend";
import { humanMinutes } from "@/domain/engine/reasons";
import { applyBattleCheckIn, toggleHabitDay } from "@/domain/habits/logic";
import { dayIndexMonday, greeting } from "@/domain/time";
import type { EnergyLevel, Mood, Suggestion } from "@/domain/types";
import { actions } from "@/store/actions";
import { useStore } from "@/store/hooks";
import { store } from "@/store/instance";
import { selectEngineSnapshot } from "@/store/selectors";
import type { TabId } from "./NavTabs";
import type { PrimedTimer } from "./TimerPanel";

const TIME_CHOICES: { v: number; label: string }[] = [
  { v: 15, label: "15 min" },
  { v: 30, label: "30 min" },
  { v: 60, label: "1 uur" },
  { v: 120, label: "2 uur" },
  { v: 180, label: "3 uur+" },
];
const ENERGY_CHOICES: { v: EnergyLevel; label: string }[] = [
  { v: "low", label: "Weinig" },
  { v: "medium", label: "Gemiddeld" },
  { v: "high", label: "Veel" },
];
const MOOD_CHOICES: { v: Mood; label: string }[] = [
  { v: "good", label: "Ja, kom maar" },
  { v: "neutral", label: "Maakt niet uit" },
  { v: "no_zin", label: "Geen zin" },
];

const KIND_LABEL: Record<Suggestion["kind"], string> = {
  task: "Taak",
  habit: "Gewoonte",
  activity: "Activiteit",
  fallback: "Idee",
};

export default function NuPanel({
  onNavigate,
  onStartTimer,
}: {
  onNavigate: (t: TabId) => void;
  onStartTimer: (p: PrimedTimer) => void;
}) {
  const settings = useStore((s) => s.settings);
  const [minutes, setMinutes] = useState<number | null>(null);
  const [energy, setEnergyLocal] = useState<EnergyLevel>(settings.energy);
  const [mood, setMoodLocal] = useState<Mood>(settings.mood);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [active, setActive] = useState<Suggestion | null>(null);
  const [checks, setChecks] = useState<Record<number, boolean>>({});

  const compute = useCallback((min: number, en: EnergyLevel, mo: Mood) => {
    const state = store.getState();
    const ctx = buildUserContext({ availableMinutes: min, energy: en, mood: mo });
    setSuggestions(recommend(selectEngineSnapshot(state), ctx, state.engineWeights, 5));
  }, []);

  useEffect(() => {
    if (minutes != null) compute(minutes, energy, mood);
  }, [minutes, energy, mood, compute]);

  const pickEnergy = (e: EnergyLevel) => {
    setEnergyLocal(e);
    actions.setEnergy(e);
  };
  const pickMood = (m: Mood) => {
    setMoodLocal(m);
    actions.setMood(m);
  };

  const reject = (sg: Suggestion) => {
    actions.rejectSuggestion(sg);
    if (minutes != null) compute(minutes, energy, mood);
  };

  const start = (sg: Suggestion) => {
    actions.acceptSuggestion(sg);
    setActive(sg);
    setChecks({});
  };

  const finishActive = () => {
    if (!active) return;
    const now = new Date();
    if (active.kind === "task" && active.refId) {
      // Guard: the task may have been completed elsewhere (other tab/device)
      // since "Start" — a blind toggle would reopen it.
      const t = store.getState().tasks.find((x) => x.id === active.refId);
      if (t && !t.completed) actions.toggleTaskDone(active.refId);
    } else if (active.kind === "habit" && active.refId) {
      const h = store.getState().habits.find((x) => x.id === active.refId);
      if (h) {
        const updated = h.battle_mode
          ? applyBattleCheckIn(h, "good", now)
          : toggleHabitDay(h, dayIndexMonday(now), now).habit;
        actions.saveHabit(updated);
        actions.recordHabitDone(h.id);
      }
    }
    setActive(null);
    if (minutes != null) compute(minutes, energy, mood);
  };

  const startTimerFor = (sg: Suggestion) => {
    const m = sg.suggestedTimerMinutes ?? (minutes ?? 25);
    onStartTimer({ minutes: m, label: sg.title, taskId: sg.kind === "task" ? sg.refId : null });
  };

  return (
    <div className="panel">
      <div className="card" style={{ background: "linear-gradient(135deg, color-mix(in srgb, var(--accent) 22%, var(--surface)), var(--surface))" }}>
        <div style={{ fontSize: 20, fontWeight: 700 }}>{greeting(new Date())} 👋</div>
        <p className="muted" style={{ marginTop: 4 }}>
          Vertel me hoeveel tijd en energie je hebt, dan denk ik met je mee.
        </p>
      </div>

      <div className="card stack">
        <div className="field">
          <label>Hoeveel tijd heb je?</label>
          <div className="chipRow">
            {TIME_CHOICES.map((c) => (
              <button key={c.v} className={`chip${minutes === c.v ? " active" : ""}`} onClick={() => setMinutes(c.v)}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label>Hoeveel energie?</label>
          <div className="chipRow">
            {ENERGY_CHOICES.map((c) => (
              <button key={c.v} className={`chip${energy === c.v ? " active" : ""}`} onClick={() => pickEnergy(c.v)}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label>Heb je ergens zin in?</label>
          <div className="chipRow">
            {MOOD_CHOICES.map((c) => (
              <button key={c.v} className={`chip${mood === c.v ? " active" : ""}`} onClick={() => pickMood(c.v)}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {active ? (
        <ActiveSession
          suggestion={active}
          checks={checks}
          onToggleCheck={(i) => setChecks((c) => ({ ...c, [i]: !c[i] }))}
          onStartTimer={() => startTimerFor(active)}
          onFinish={finishActive}
          onCancel={() => setActive(null)}
        />
      ) : minutes == null ? (
        <div className="emptyState">
          <span className="ico">🧭</span>
          <p className="muted">Kies hierboven je tijd om suggesties te zien.</p>
        </div>
      ) : (
        <div className="stack">
          <div className="rowBetween">
            <span className="sectionTitle">Voor jou nu</span>
            <button className="btn btnGhost" style={{ padding: "6px 10px", fontSize: 13 }} onClick={() => compute(minutes, energy, mood)}>
              🔄 Ververs
            </button>
          </div>
          {suggestions.map((sg) => (
            <SuggestionCard key={sg.id} sg={sg} onStart={() => start(sg)} onReject={() => reject(sg)} />
          ))}
        </div>
      )}

      <div className="grid2">
        <button className="btn" onClick={() => onNavigate("planning")}>🌙 Plan mijn avond</button>
        <button className="btn" onClick={() => onNavigate("taken")}>➕ Snelle taak</button>
      </div>
    </div>
  );
}

function SuggestionCard({ sg, onStart, onReject }: { sg: Suggestion; onStart: () => void; onReject: () => void }) {
  return (
    <div className="card tight" style={{ animation: "pop 0.25s ease" }}>
      <div className="rowGap" style={{ alignItems: "flex-start" }}>
        <div style={{ fontSize: 28, lineHeight: 1 }}>{sg.icon}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="rowBetween">
            <strong style={{ fontSize: 15 }}>{sg.title}</strong>
            <span className="badge">{KIND_LABEL[sg.kind]}</span>
          </div>
          <div className="muted3" style={{ marginTop: 2 }}>
            💡 {sg.reason}
            {sg.estimatedMinutes ? ` · ${humanMinutes(sg.estimatedMinutes)}` : ""}
          </div>
        </div>
      </div>
      <div className="rowGap" style={{ marginTop: 12 }}>
        <button className="btn btnPrimary" style={{ flex: 1 }} onClick={onStart}>Start</button>
        <button className="btn btnGhost" onClick={onReject}>Niet nu</button>
      </div>
    </div>
  );
}

function ActiveSession({
  suggestion,
  checks,
  onToggleCheck,
  onStartTimer,
  onFinish,
  onCancel,
}: {
  suggestion: Suggestion;
  checks: Record<number, boolean>;
  onToggleCheck: (i: number) => void;
  onStartTimer: () => void;
  onFinish: () => void;
  onCancel: () => void;
}) {
  const list = suggestion.checklist ?? [];
  return (
    <div className="card stack" style={{ borderColor: "color-mix(in srgb, var(--accent) 40%, transparent)" }}>
      <div className="rowBetween">
        <strong>{suggestion.icon} {suggestion.title}</strong>
        <button className="iconBtn" onClick={onCancel}>✕</button>
      </div>
      {list.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="sectionTitle">Checklist</span>
          {list.map((item, i) => (
            <label key={i} className="rowGap" style={{ cursor: "pointer" }}>
              <input type="checkbox" checked={!!checks[i]} onChange={() => onToggleCheck(i)} />
              <span style={{ textDecoration: checks[i] ? "line-through" : "none", color: checks[i] ? "var(--text3)" : "var(--text)" }}>
                {item}
              </span>
            </label>
          ))}
        </div>
      )}
      <div className="rowGap">
        {suggestion.suggestedTimerMinutes != null && (
          <button className="btn btnPrimary" style={{ flex: 1 }} onClick={onStartTimer}>
            ⏱️ Timer starten ({humanMinutes(suggestion.suggestedTimerMinutes)})
          </button>
        )}
        <button className="btn" style={{ flex: 1 }} onClick={onFinish}>✓ Klaar</button>
      </div>
    </div>
  );
}
