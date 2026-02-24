"use client";

import { useState, useCallback } from "react";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  defaultTasks,
  genTaskId,
  priorityConfig,
  recurringLabels,
  type Task,
  type TaskPriority,
  type RecurringType,
} from "@/data/tasks";
import styles from "./TasksPanel.module.css";

type Props = {
  active: boolean;
  tasks: Task[];
  onTasksChange: (tasks: Task[]) => void;
};

export default function TasksPanel({ active, tasks, onTasksChange }: Props) {
  const [showAdd, setShowAdd] = useState(false);
  const [filter, setFilter] = useState<"all" | "active" | "done">("all");
  const [editingTask, setEditingTask] = useState<Task | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
  );

  const filtered = tasks.filter((t) => {
    if (filter === "active") return !t.completed;
    if (filter === "done") return t.completed;
    return true;
  });

  function handleDragEnd(event: DragEndEvent) {
    const { active: a, over } = event;
    if (!over || a.id === over.id) return;
    const oldIdx = tasks.findIndex((t) => t.id === a.id);
    const newIdx = tasks.findIndex((t) => t.id === over.id);
    if (oldIdx === -1 || newIdx === -1) return;
    onTasksChange(arrayMove(tasks, oldIdx, newIdx));
  }

  function addTask(task: Task) {
    onTasksChange([...tasks, task]);
    setShowAdd(false);
  }

  function updateTask(updated: Task) {
    onTasksChange(tasks.map((t) => (t.id === updated.id ? updated : t)));
    setEditingTask(null);
  }

  function toggleTask(id: string) {
    onTasksChange(
      tasks.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t))
    );
  }

  function toggleSubtask(taskId: string, subtaskId: string) {
    onTasksChange(
      tasks.map((t) => {
        if (t.id !== taskId) return t;
        return {
          ...t,
          subtasks: t.subtasks.map((s) =>
            s.id === subtaskId ? { ...s, completed: !s.completed } : s
          ),
        };
      })
    );
  }

  function deleteTask(id: string) {
    onTasksChange(tasks.filter((t) => t.id !== id));
  }

  const completedCount = tasks.filter((t) => t.completed).length;

  return (
    <div className={`${styles.panel} ${active ? styles.active : ""}`}>
      <div className={styles.container}>
        <div className={styles.header}>
          <div className={styles.stats}>
            <span className={styles.statHighlight}>{completedCount}/{tasks.length}</span> taken voltooid
          </div>
          <button className={styles.addBtn} onClick={() => { setEditingTask(null); setShowAdd(true); }}>
            + Nieuwe taak
          </button>
        </div>

        <div className={styles.filters}>
          {(["all", "active", "done"] as const).map((f) => (
            <button
              key={f}
              className={`${styles.filterBtn} ${filter === f ? styles.filterActive : ""}`}
              onClick={() => setFilter(f)}
            >
              {f === "all" ? "Alles" : f === "active" ? "Actief" : "Voltooid"}
            </button>
          ))}
        </div>

        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={filtered.map((t) => t.id)} strategy={verticalListSortingStrategy}>
            <div className={styles.taskList}>
              {filtered.map((task) => (
                <SortableTaskItem
                  key={task.id}
                  task={task}
                  onToggle={toggleTask}
                  onToggleSubtask={toggleSubtask}
                  onEdit={setEditingTask}
                  onDelete={deleteTask}
                />
              ))}
              {filtered.length === 0 && (
                <div className={styles.emptyState}>
                  {filter === "done" ? "Nog geen voltooide taken" : "Geen taken gevonden"}
                </div>
              )}
            </div>
          </SortableContext>
        </DndContext>
      </div>

      {(showAdd || editingTask) && (
        <TaskForm
          task={editingTask}
          onSave={editingTask ? updateTask : addTask}
          onClose={() => { setShowAdd(false); setEditingTask(null); }}
        />
      )}
    </div>
  );
}

function SortableTaskItem({
  task,
  onToggle,
  onToggleSubtask,
  onEdit,
  onDelete,
}: {
  task: Task;
  onToggle: (id: string) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onEdit: (task: Task) => void;
  onDelete: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: task.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const prio = priorityConfig[task.priority];
  const completedSubs = task.subtasks.filter((s) => s.completed).length;
  const deadline = task.deadline ? new Date(task.deadline) : null;
  const isOverdue = deadline && deadline < new Date() && !task.completed;

  return (
    <div ref={setNodeRef} style={style} className={`${styles.taskCard} ${task.completed ? styles.taskDone : ""}`}>
      <div className={styles.taskTop}>
        <div className={styles.dragHandle} {...attributes} {...listeners}>
          &#9776;
        </div>
        <div
          className={styles.taskCheckbox}
          style={{ borderColor: prio.color }}
          onClick={() => onToggle(task.id)}
        >
          {task.completed && <span style={{ color: prio.color }}>&#10003;</span>}
        </div>
        <div className={styles.taskContent} onClick={() => onEdit(task)}>
          <div className={styles.taskTitle}>{task.title}</div>
          <div className={styles.taskMeta}>
            <span className={styles.priorityBadge} style={{ color: prio.color, borderColor: `${prio.color}44` }}>
              {prio.label}
            </span>
            {task.recurring !== "none" && (
              <span className={styles.recurringBadge}>{recurringLabels[task.recurring]}</span>
            )}
            {task.timeslot && <span className={styles.timeBadge}>{task.timeslot}</span>}
            {deadline && (
              <span className={`${styles.deadlineBadge} ${isOverdue ? styles.overdue : ""}`}>
                {deadline.toLocaleDateString("nl-NL", { day: "numeric", month: "short" })}
              </span>
            )}
          </div>
        </div>
        <button className={styles.deleteBtn} onClick={() => onDelete(task.id)}>&#10005;</button>
      </div>

      {task.subtasks.length > 0 && (
        <div className={styles.subtasks}>
          <div className={styles.subtaskHeader}>
            Subtaken ({completedSubs}/{task.subtasks.length})
          </div>
          {task.subtasks.map((sub) => (
            <div
              key={sub.id}
              className={`${styles.subtaskItem} ${sub.completed ? styles.subtaskDone : ""}`}
              onClick={() => onToggleSubtask(task.id, sub.id)}
            >
              <div className={styles.subtaskCheck}>
                {sub.completed && <span>&#10003;</span>}
              </div>
              <span>{sub.title}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function TaskForm({
  task,
  onSave,
  onClose,
}: {
  task: Task | null;
  onSave: (task: Task) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(task?.title || "");
  const [description, setDescription] = useState(task?.description || "");
  const [priority, setPriority] = useState<TaskPriority>(task?.priority || "medium");
  const [deadline, setDeadline] = useState(task?.deadline?.slice(0, 10) || "");
  const [timeslot, setTimeslot] = useState(task?.timeslot || "");
  const [recurring, setRecurring] = useState<RecurringType>(task?.recurring || "none");
  const [subtaskInput, setSubtaskInput] = useState("");
  const [subtasks, setSubtasks] = useState<Task[]>(task?.subtasks || []);

  function addSubtask() {
    if (!subtaskInput.trim()) return;
    setSubtasks((prev) => [
      ...prev,
      {
        id: genTaskId(),
        title: subtaskInput.trim(),
        description: "",
        priority: "medium",
        completed: false,
        deadline: null,
        timeslot: null,
        recurring: "none",
        parent_id: null,
        subtasks: [],
        order_index: prev.length,
        created_at: new Date().toISOString(),
        estimatedMinutes: null,
        linkedHabitId: null,
      },
    ]);
    setSubtaskInput("");
  }

  function removeSubtask(id: string) {
    setSubtasks((prev) => prev.filter((s) => s.id !== id));
  }

  function handleSubmit() {
    if (!title.trim()) return;
    onSave({
      id: task?.id || genTaskId(),
      title: title.trim(),
      description: description.trim(),
      priority,
      completed: task?.completed || false,
      deadline: deadline ? new Date(deadline).toISOString() : null,
      timeslot: timeslot || null,
      recurring,
      parent_id: null,
      subtasks,
      order_index: task?.order_index || 0,
      created_at: task?.created_at || new Date().toISOString(),
      estimatedMinutes: task?.estimatedMinutes || null,
      linkedHabitId: task?.linkedHabitId || null,
    });
  }

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.form} onClick={(e) => e.stopPropagation()}>
        <h3>{task ? "Taak bewerken" : "Nieuwe taak"}</h3>

        <input
          className={styles.formInput}
          placeholder="Taak titel..."
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          autoFocus
        />

        <textarea
          className={styles.formTextarea}
          placeholder="Beschrijving (optioneel)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
        />

        <div className={styles.formRow}>
          <label>Prioriteit</label>
          <div className={styles.prioritySelect}>
            {(["high", "medium", "low"] as const).map((p) => (
              <button
                key={p}
                className={`${styles.prioBtn} ${priority === p ? styles.prioActive : ""}`}
                style={priority === p ? { background: `${priorityConfig[p].color}22`, borderColor: priorityConfig[p].color, color: priorityConfig[p].color } : {}}
                onClick={() => setPriority(p)}
              >
                {priorityConfig[p].label}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.formRow}>
          <label>Deadline</label>
          <input type="date" className={styles.formInput} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
        </div>

        <div className={styles.formRow}>
          <label>Tijdslot</label>
          <input type="time" className={styles.formInput} value={timeslot} onChange={(e) => setTimeslot(e.target.value)} />
        </div>

        <div className={styles.formRow}>
          <label>Herhaling</label>
          <div className={styles.recurringSelect}>
            {(["none", "daily", "weekly", "monthly"] as const).map((r) => (
              <button
                key={r}
                className={`${styles.recurBtn} ${recurring === r ? styles.recurActive : ""}`}
                onClick={() => setRecurring(r)}
              >
                {recurringLabels[r]}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.formRow}>
          <label>Subtaken</label>
          <div className={styles.subtaskInputRow}>
            <input
              className={styles.formInput}
              placeholder="Subtaak toevoegen..."
              value={subtaskInput}
              onChange={(e) => setSubtaskInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addSubtask()}
            />
            <button className={styles.subtaskAddBtn} onClick={addSubtask}>+</button>
          </div>
          {subtasks.map((s) => (
            <div key={s.id} className={styles.subtaskFormItem}>
              <span>{s.title}</span>
              <button className={styles.subtaskRemoveBtn} onClick={() => removeSubtask(s.id)}>&#10005;</button>
            </div>
          ))}
        </div>

        <div className={styles.formActions}>
          <button className={styles.cancelBtn} onClick={onClose}>Annuleren</button>
          <button className={styles.saveBtn} onClick={handleSubmit}>
            {task ? "Opslaan" : "Toevoegen"}
          </button>
        </div>
      </div>
    </div>
  );
}
