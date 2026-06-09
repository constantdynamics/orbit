"use client";

import { useState } from "react";
import { makeId } from "@/domain/ids";
import {
  activityOptions, detectConflicts, formatPrepTime, generatePrepSteps,
  getActivityIcon, getActivityLabel, slotLabels, slotTimes,
} from "@/domain/planning/prep";
import { planWindDown } from "@/domain/planning/sleep";
import { DAY_NAMES } from "@/domain/time";
import type { ActivityType, DaySlot, PlannedActivity } from "@/domain/types";
import { actions } from "@/store/actions";
import { useStore } from "@/store/hooks";

export default function PlanningPanel() {
  const weekPlan = useStore((s) => s.weekPlan);
  const [adding, setAdding] = useState(false);
  const activities = [...(weekPlan?.activities ?? [])].sort((a, b) => a.dayIndex - b.dayIndex || a.startTime.localeCompare(b.startTime));
  const conflicts = detectConflicts(activities);

  return (
    <div className="panel">
      <div className="rowBetween">
        <span className="sectionTitle">Weekplanning</span>
        <button className="btn btnPrimary" onClick={() => setAdding(true)}>＋ Activiteit</button>
      </div>

      {activities.length === 0 ? (
        <div className="emptyState"><span className="ico">📅</span><h3>Lege week</h3><p className="muted">Plan een sport of activiteit en ik maak een voorbereiding voor je.</p></div>
      ) : (
        activities.map((a) => <ActivityCard key={a.id} activity={a} conflict={conflicts.has(a.id)} />)
      )}

      <SleepCard />

      {adding && <ActivityForm onClose={() => setAdding(false)} />}
    </div>
  );
}

function ActivityCard({ activity, conflict }: { activity: PlannedActivity; conflict: boolean }) {
  const doneCount = activity.prepSteps.filter((p) => p.done).length;
  const steps = [...activity.prepSteps].sort((a, b) => b.offsetMinutes - a.offsetMinutes);
  return (
    <div className="card stack">
      <div className="rowBetween">
        <div className="rowGap">
          <span style={{ fontSize: 24 }}>{getActivityIcon(activity.activity)}</span>
          <div>
            <div style={{ fontWeight: 700 }}>{getActivityLabel(activity.activity, activity.customName)}</div>
            <div className="muted3">{DAY_NAMES[activity.dayIndex]} · {activity.startTime} · {activity.durationMinutes} min</div>
          </div>
        </div>
        {conflict && <span className="badge" style={{ color: "#ef4444" }}>⚠️ overlap</span>}
      </div>

      <div>
        <div className="rowBetween muted3"><span>Voorbereiding</span><span>{doneCount}/{steps.length}</span></div>
        <div className="progress" style={{ marginTop: 4 }}><span style={{ width: `${steps.length ? (doneCount / steps.length) * 100 : 0}%` }} /></div>
      </div>

      <div className="stack" style={{ gap: 4 }}>
        {steps.map((p) => (
          <label key={p.id} className="rowGap" style={{ cursor: "pointer", fontSize: 13 }}>
            <input type="checkbox" checked={p.done} onChange={() => actions.togglePrep(activity.id, p.id)} />
            <span className="badge" style={{ minWidth: 46, justifyContent: "center" }}>{formatPrepTime(activity.startTime, p.offsetMinutes)}</span>
            <span style={{ textDecoration: p.done ? "line-through" : "none", color: p.done ? "var(--text3)" : "var(--text)" }}>{p.label}</span>
          </label>
        ))}
      </div>

      <div className="rowGap" style={{ justifyContent: "flex-end" }}>
        <button className="btn btnDanger" style={{ padding: "6px 10px", fontSize: 13 }} onClick={() => actions.deleteActivity(activity.id)}>Verwijder</button>
      </div>
    </div>
  );
}

function ActivityForm({ onClose }: { onClose: () => void }) {
  const [type, setType] = useState<ActivityType>("hardlopen");
  const [customName, setCustomName] = useState("");
  const [dayIndex, setDayIndex] = useState(0);
  const [slot, setSlot] = useState<DaySlot>("avond");
  const [startTime, setStartTime] = useState(slotTimes.avond);
  const opt = activityOptions.find((o) => o.type === type);
  const [duration, setDuration] = useState(opt?.defaultDuration ?? 60);

  const create = () => {
    const activity: PlannedActivity = {
      id: makeId("act"),
      activity: type,
      customName: type === "anders" ? customName || "Activiteit" : undefined,
      day: DAY_NAMES[dayIndex],
      dayIndex,
      slot,
      startTime,
      durationMinutes: duration,
      prepSteps: generatePrepSteps(type),
      notes: "",
    };
    actions.upsertActivity(activity);
    onClose();
  };

  return (
    <div className="modalOverlay" onClick={onClose}>
      <div className="modal stack" onClick={(e) => e.stopPropagation()}>
        <div className="rowBetween">
          <strong style={{ fontSize: 17 }}>Activiteit plannen</strong>
          <button className="iconBtn" onClick={onClose}>✕</button>
        </div>

        <div className="field"><label>Wat ga je doen?</label>
          <div className="chipRow">
            {activityOptions.map((o) => (
              <button key={o.type} className={`chip${type === o.type ? " active" : ""}`} onClick={() => { setType(o.type); setDuration(o.defaultDuration); }}>{o.icon} {o.label}</button>
            ))}
          </div>
        </div>
        {type === "anders" && (
          <div className="field"><label>Naam</label><input className="input" value={customName} onChange={(e) => setCustomName(e.target.value)} /></div>
        )}
        <div className="field"><label>Dag</label>
          <select className="select" value={dayIndex} onChange={(e) => setDayIndex(Number(e.target.value))}>
            {DAY_NAMES.map((d, i) => <option key={d} value={i}>{d}</option>)}
          </select>
        </div>
        <div className="field"><label>Dagdeel</label>
          <div className="chipRow">
            {(Object.keys(slotLabels) as DaySlot[]).map((s) => (
              <button key={s} className={`chip${slot === s ? " active" : ""}`} onClick={() => { setSlot(s); setStartTime(slotTimes[s]); }}>{slotLabels[s]}</button>
            ))}
          </div>
        </div>
        <div className="grid2">
          <div className="field"><label>Starttijd</label><input className="input" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} /></div>
          <div className="field"><label>Duur (min)</label><input className="input" type="number" value={duration} onChange={(e) => setDuration(Number(e.target.value))} /></div>
        </div>
        <button className="btn btnPrimary btnBlock" onClick={create}>Plannen + voorbereiding maken</button>
      </div>
    </div>
  );
}

function SleepCard() {
  const [wake, setWake] = useState("07:00");
  const [hours, setHours] = useState(8);
  const plan = planWindDown({ wakeTime: wake, sleepDurationMin: hours * 60 });

  return (
    <div className="card stack">
      <span className="sectionTitle">🌙 Slaapplanner</span>
      <div className="grid2">
        <div className="field"><label>Wakker worden</label><input className="input" type="time" value={wake} onChange={(e) => setWake(e.target.value)} /></div>
        <div className="field"><label>Slaap: {hours} uur</label><input type="range" min={5} max={10} value={hours} onChange={(e) => setHours(Number(e.target.value))} /></div>
      </div>
      <p className="muted">Naar bed om <strong style={{ color: "var(--accent)" }}>{plan.sleepStart}</strong> voor {hours} uur slaap.</p>
      <div className="stack" style={{ gap: 4 }}>
        {plan.steps.map((s, i) => (
          <div key={i} className="rowGap" style={{ fontSize: 13 }}>
            <span className="badge" style={{ minWidth: 46, justifyContent: "center" }}>{s.time}</span>
            <span>{s.icon} {s.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
