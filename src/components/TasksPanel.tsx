"use client";

import { useState } from "react";
import { makeId } from "@/domain/ids";
import { isOverdue, priorityConfig, recurringLabels } from "@/domain/tasks";
import { formatRelativeDeadline } from "@/domain/time";
import type { RecurringType, Task, TaskPriority } from "@/domain/types";
import { actions } from "@/store/actions";
import { useStore } from "@/store/hooks";

type Filter = "all" | "open" | "done";

function toDateInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().split("T")[0];
}

export default function TasksPanel() {
  const tasks = useStore((s) => s.tasks);
  const [filter, setFilter] = useState<Filter>("open");
  const [editing, setEditing] = useState<Task | "new" | null>(null);

  const now = new Date();
  const ordered = [...tasks].sort((a, b) => a.order_index - b.order_index);
  const visible = ordered.filter((t) => (filter === "all" ? true : filter === "open" ? !t.completed : t.completed));

  const move = (id: string, dir: -1 | 1) => {
    const ids = ordered.map((t) => t.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    actions.reorderTasks(ids);
  };

  return (
    <div className="panel">
      <div className="rowBetween">
        <div className="chipRow">
          {(["open", "all", "done"] as Filter[]).map((f) => (
            <button key={f} className={`chip${filter === f ? " active" : ""}`} onClick={() => setFilter(f)}>
              {f === "open" ? "Open" : f === "all" ? "Alles" : "Klaar"}
            </button>
          ))}
        </div>
        <button className="btn btnPrimary" onClick={() => setEditing("new")}>＋ Taak</button>
      </div>

      {visible.length === 0 ? (
        <div className="emptyState">
          <span className="ico">📝</span>
          <h3>Niets hier</h3>
          <p className="muted">Voeg een taak toe om te beginnen.</p>
        </div>
      ) : (
        visible.map((t) => {
          const overdue = isOverdue(t, now);
          const rel = formatRelativeDeadline(t.deadline, now);
          return (
            <div key={t.id} className="card tight">
              <div className="rowGap" style={{ alignItems: "flex-start" }}>
                <input type="checkbox" checked={t.completed} onChange={() => actions.toggleTaskDone(t.id)} style={{ marginTop: 4 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, textDecoration: t.completed ? "line-through" : "none", color: t.completed ? "var(--text3)" : "var(--text)" }}>
                    {t.title}
                  </div>
                  {t.description && <div className="muted3" style={{ marginTop: 2 }}>{t.description}</div>}
                  <div className="rowGap" style={{ flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                    <span className="badge" style={{ color: priorityConfig[t.priority].color }}>
                      {priorityConfig[t.priority].icon} {priorityConfig[t.priority].label}
                    </span>
                    {t.estimatedMinutes != null && <span className="badge">⏳ {t.estimatedMinutes}m</span>}
                    {t.timeslot && <span className="badge">🕘 {t.timeslot}</span>}
                    {rel && <span className="badge" style={{ color: overdue ? "#ef4444" : undefined }}>📅 {rel}</span>}
                    {t.recurring !== "none" && <span className="badge">🔁 {recurringLabels[t.recurring]}</span>}
                  </div>
                  {t.subtasks.length > 0 && (
                    <div className="stack" style={{ gap: 4, marginTop: 8 }}>
                      {t.subtasks.map((sub) => (
                        <label key={sub.id} className="rowGap" style={{ fontSize: 13, cursor: "pointer" }}>
                          <input type="checkbox" checked={sub.completed} onChange={() => actions.toggleSubtask(t.id, sub.id)} />
                          <span style={{ textDecoration: sub.completed ? "line-through" : "none", color: sub.completed ? "var(--text3)" : "var(--text2)" }}>{sub.title}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
                <div className="stack" style={{ gap: 4 }}>
                  <button className="iconBtn" onClick={() => move(t.id, -1)} aria-label="omhoog">↑</button>
                  <button className="iconBtn" onClick={() => move(t.id, 1)} aria-label="omlaag">↓</button>
                </div>
              </div>
              <div className="rowGap" style={{ marginTop: 8, justifyContent: "flex-end" }}>
                <button className="btn btnGhost" style={{ padding: "6px 10px", fontSize: 13 }} onClick={() => setEditing(t)}>Bewerk</button>
                <button className="btn btnDanger" style={{ padding: "6px 10px", fontSize: 13 }} onClick={() => actions.deleteTask(t.id)}>Verwijder</button>
              </div>
            </div>
          );
        })
      )}

      {editing && <TaskForm task={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function TaskForm({ task, onClose }: { task: Task | null; onClose: () => void }) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? "medium");
  const [estimate, setEstimate] = useState(task?.estimatedMinutes?.toString() ?? "");
  const [deadline, setDeadline] = useState(toDateInput(task?.deadline ?? null));
  const [timeslot, setTimeslot] = useState(task?.timeslot ?? "");
  const [recurring, setRecurring] = useState<RecurringType>(task?.recurring ?? "none");
  const [subtasks, setSubtasks] = useState<{ id: string; title: string; completed: boolean }[]>(
    task?.subtasks.map((s) => ({ id: s.id, title: s.title, completed: s.completed })) ?? [],
  );

  const save = () => {
    if (!title.trim()) return;
    const base = {
      title: title.trim(),
      description: description.trim(),
      priority,
      estimatedMinutes: estimate ? Number(estimate) : null,
      deadline: deadline ? new Date(deadline).toISOString() : null,
      timeslot: timeslot || null,
      recurring,
    };
    if (task) {
      actions.updateTask({
        ...task,
        ...base,
        subtasks: subtasks.map((s, i) => {
          const existing = task.subtasks.find((x) => x.id === s.id);
          return existing ? { ...existing, title: s.title, completed: s.completed } : makeSub(s.title, i);
        }),
      });
    } else {
      actions.addTask({ ...base, subtasks: subtasks.map((s, i) => makeSub(s.title, i)) });
    }
    onClose();
  };

  return (
    <div className="modalOverlay" onClick={onClose}>
      <div className="modal stack" onClick={(e) => e.stopPropagation()}>
        <div className="rowBetween">
          <strong style={{ fontSize: 17 }}>{task ? "Taak bewerken" : "Nieuwe taak"}</strong>
          <button className="iconBtn" onClick={onClose}>✕</button>
        </div>
        <div className="field"><label>Titel</label><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus /></div>
        <div className="field"><label>Beschrijving</label><textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        <div className="grid2">
          <div className="field"><label>Prioriteit</label>
            <select className="select" value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)}>
              <option value="high">Hoog</option><option value="medium">Midden</option><option value="low">Laag</option>
            </select>
          </div>
          <div className="field"><label>Duur (min)</label><input className="input" type="number" value={estimate} onChange={(e) => setEstimate(e.target.value)} /></div>
        </div>
        <div className="grid2">
          <div className="field"><label>Deadline</label><input className="input" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></div>
          <div className="field"><label>Tijdstip</label><input className="input" type="time" value={timeslot} onChange={(e) => setTimeslot(e.target.value)} /></div>
        </div>
        <div className="field"><label>Herhaling</label>
          <select className="select" value={recurring} onChange={(e) => setRecurring(e.target.value as RecurringType)}>
            {(Object.keys(recurringLabels) as RecurringType[]).map((r) => <option key={r} value={r}>{recurringLabels[r]}</option>)}
          </select>
        </div>
        <div className="field">
          <label>Subtaken</label>
          {subtasks.map((s, i) => (
            <div key={s.id} className="rowGap" style={{ marginBottom: 6 }}>
              <input className="input" value={s.title} onChange={(e) => setSubtasks((arr) => arr.map((x, xi) => (xi === i ? { ...x, title: e.target.value } : x)))} />
              <button className="iconBtn" onClick={() => setSubtasks((arr) => arr.filter((_, xi) => xi !== i))}>✕</button>
            </div>
          ))}
          <button className="btn btnGhost" onClick={() => setSubtasks((arr) => [...arr, { id: makeId("task"), title: "", completed: false }])}>＋ Subtaak</button>
        </div>
        <button className="btn btnPrimary btnBlock" onClick={save}>Opslaan</button>
      </div>
    </div>
  );
}

function makeSub(title: string, order: number): Task {
  return {
    id: makeId("task"), title: title.trim(), description: "", priority: "medium", completed: false,
    deadline: null, timeslot: null, recurring: "none", parent_id: null, subtasks: [],
    order_index: order, created_at: new Date().toISOString(), estimatedMinutes: null, linkedHabitId: null,
  };
}
