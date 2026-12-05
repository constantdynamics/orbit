"use client";
import { useEffect, useRef, useState } from "react";
import { addDays, startOfWeek, weekdayOf } from "@/domain/dates";
import { recurrenceLabel } from "@/domain/tasks";
import type { Priority, Recurrence, Task } from "@/domain/types";
import { actions } from "@/store/actions";
import { useDb, useSettings, useToday } from "@/store/hooks";
import { store } from "@/store/instance";
import { sortedLists } from "@/store/selectors";
import { Button, Check, Chip, Field, Icon, IconButton, Segmented, Sheet } from "@/ui/kit";

const ESTIMATES = [5, 15, 25, 30, 45, 60, 90, 120];
type RecChoice = "none" | "daily" | "weekdays" | "weekly" | "biweekly" | "monthly";

function recChoice(r: Recurrence | null): RecChoice {
  if (!r) return "none";
  if (r.freq === "weekly" && r.interval === 2) return "biweekly";
  return r.freq;
}

function toRecurrence(c: RecChoice, due: string | null, today: string): Recurrence | null {
  const wd = weekdayOf(due ?? today);
  switch (c) {
    case "none":
      return null;
    case "daily":
      return { freq: "daily", interval: 1 };
    case "weekdays":
      return { freq: "weekdays", interval: 1 };
    case "weekly":
      return { freq: "weekly", interval: 1, byWeekday: [wd] };
    case "biweekly":
      return { freq: "weekly", interval: 2, byWeekday: [wd] };
    case "monthly":
      return { freq: "monthly", interval: 1 };
  }
}

/**
 * Task details. Opening an existing task focuses the sheet content, not the title, so the
 * phone keyboard stays down; only `creating` (a task that was just made) focuses the title
 * (DECISIONS 15).
 */
export function TaskSheet({ taskId, onClose, creating }: { taskId: string | null; onClose: () => void; creating?: boolean }) {
  const db = useDb();
  const task = taskId ? db.tasks[taskId] : undefined;
  const open = !!task && !task.deletedAt;
  return (
    <Sheet open={open} onClose={onClose} title={task?.doneAt ? "Afgeronde taak" : "Taak"}>
      {open ? <TaskEditor key={task.id} task={task} onClose={onClose} creating={!!creating} /> : null}
    </Sheet>
  );
}

function TaskEditor({ task, onClose, creating }: { task: Task; onClose: () => void; creating: boolean }) {
  const db = useDb();
  const today = useToday();
  const settings = useSettings();
  const lists = sortedLists(db);
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const [newItem, setNewItem] = useState("");

  const draft = useRef({ title, notes });
  draft.current = { title, notes };

  const commitText = () => {
    const cur = store.getState().db.tasks[task.id];
    if (!cur || cur.deletedAt) return;
    const t = draft.current.title.trim();
    const patch: Partial<Task> = {};
    if (t && t !== cur.title) patch.title = t;
    if (draft.current.notes !== cur.notes) patch.notes = draft.current.notes;
    if (Object.keys(patch).length) actions.updateTask(task.id, patch);
  };

  // Also commit when the sheet closes without a blur (Escape, back button).
  useEffect(() => () => commitText(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (patch: Partial<Task>) => actions.updateTask(task.id, patch);
  const nextMonday = addDays(startOfWeek(today), 7);
  const done = !!task.doneAt;

  return (
    <div className="task-editor" onBlur={commitText} tabIndex={-1} data-autofocus={creating ? undefined : ""}>
      <div className="task-editor-title">
        <Check checked={done} onToggle={() => actions.toggleTask(task.id)} label={done ? "Terugzetten" : "Afvinken"} />
        <label className="flex-1 min-w-0">
          <span className="sr-only">Titel</span>
          <textarea
            data-autofocus={creating ? "" : undefined}
            value={title}
            onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))}
            rows={1}
            className="input text-lg font-semibold"
            style={{ minHeight: 48, resize: "none", fieldSizing: "content" } as React.CSSProperties}
          />
        </label>
      </div>

      <section aria-label="Wanneer" className="flex flex-col gap-2">
        <span className="label pl-1.5">Wanneer</span>
        <div className="flex flex-wrap gap-2">
          <Chip active={task.due === today} onClick={() => set({ due: today })} icon="sun-horizon">
            Vandaag
          </Chip>
          <Chip active={task.due === addDays(today, 1)} onClick={() => set({ due: addDays(today, 1) })} icon="calendar-dots">
            Morgen
          </Chip>
          <Chip active={task.due === nextMonday} onClick={() => set({ due: nextMonday })} icon="calendar-blank">
            Volgende week
          </Chip>
          <Chip active={!task.due} onClick={() => set({ due: null, dueTime: null, recurrence: null })} icon="planet">
            Ooit
          </Chip>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Datum">
            <input type="date" className="input" value={task.due ?? ""} onChange={(e) => set({ due: e.target.value || null })} />
          </Field>
          <Field label="Tijd">
            <input type="time" className="input" value={task.dueTime ?? ""} disabled={!task.due} onChange={(e) => set({ dueTime: e.target.value || null })} />
          </Field>
        </div>
        <Field label="Herhalen" hint={task.recurrence ? `Na afvinken komt de volgende vanzelf terug (${recurrenceLabel(task.recurrence)}).` : undefined}>
          <select
            className="input"
            value={recChoice(task.recurrence)}
            onChange={(e) => {
              const r = toRecurrence(e.target.value as RecChoice, task.due, today);
              set({ recurrence: r, ...(r && !task.due ? { due: today } : {}) });
            }}
          >
            <option value="none">Niet</option>
            <option value="daily">Elke dag</option>
            <option value="weekdays">Elke werkdag</option>
            <option value="weekly">Elke week</option>
            <option value="biweekly">Om de week</option>
            <option value="monthly">Elke maand</option>
          </select>
        </Field>
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Lijst">
          <select className="input" value={task.listId ?? ""} onChange={(e) => actions.moveToList(task.id, e.target.value || null)}>
            <option value="">Geen lijst</option>
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="field">
          <span>Prioriteit</span>
          <Segmented
            label="Prioriteit"
            value={String(task.priority === 1 ? 1 : task.priority === 3 ? 3 : 2)}
            onChange={(v) => set({ priority: v === "2" ? null : (Number(v) as Priority) })}
            options={[
              { value: "1", label: "Hoog" },
              { value: "2", label: "Normaal" },
              { value: "3", label: "Laag" },
            ]}
          />
        </div>
      </div>

      <section aria-label="Duur" className="flex flex-col gap-2">
        <span className="label pl-1.5">Hoe lang duurt het?</span>
        <div className="flex flex-wrap gap-2">
          {ESTIMATES.map((m) => (
            <Chip key={m} active={task.estimateMin === m} onClick={() => set({ estimateMin: task.estimateMin === m ? null : m })}>
              {m < 60 ? `${m} min` : m === 60 ? "1 uur" : m === 90 ? "1,5 uur" : "2 uur"}
            </Chip>
          ))}
        </div>
      </section>

      <section aria-label="Checklist" className="flex flex-col gap-1">
        <span className="label pl-1.5">Checklist</span>
        {task.checklist.map((c) => (
          <div key={c.id} className="flex items-center gap-3 min-h-11">
            <Check checked={c.done} onToggle={() => actions.toggleChecklistItem(task.id, c.id)} label={c.title} />
            <span className={c.done ? "flex-1 line-through text-text3" : "flex-1"}>{c.title}</span>
            <IconButton icon="x" label={`${c.title} verwijderen`} onClick={() => actions.removeChecklistItem(task.id, c.id)} />
          </div>
        ))}
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            actions.addChecklistItem(task.id, newItem);
            setNewItem("");
          }}
        >
          <input className="input" placeholder="Stap toevoegen" value={newItem} onChange={(e) => setNewItem(e.target.value)} aria-label="Stap toevoegen" />
          <IconButton icon="plus" label="Toevoegen" tonal type="submit" />
        </form>
      </section>

      <Field label="Notities">
        <textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Details, links, adres…" />
      </Field>

      <div className="flex flex-wrap gap-2">
        {!done ? (
          <Button
            variant="primary"
            icon="play"
            onClick={() => {
              commitText();
              actions.startTimer({ label: title.trim() || task.title, minutes: task.estimateMin ?? settings.focusMinutes, taskId: task.id, icon: "timer" });
              onClose();
            }}
          >
            Start focus
          </Button>
        ) : null}
        <Button
          variant="danger"
          icon="trash"
          className="ml-auto"
          onClick={() => {
            actions.deleteTask(task.id);
            onClose();
          }}
        >
          Verwijderen
        </Button>
      </div>
      <p className="m-0 text-xs text-text3 flex items-center gap-1.5">
        <Icon name="info" size={14} />
        Wijzigingen worden meteen bewaard.
      </p>
    </div>
  );
}
