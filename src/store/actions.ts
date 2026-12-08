// All user-facing mutations. Every write goes through store.transact so it is
// persisted, queued for sync and (where it matters) undoable.
import { findOccurrence, parseOccurrenceKey } from "@/domain/agenda";
import { addDays, dateKey, fromMin, isWeekKey, toMin, todayKey, weekdayOf } from "@/domain/dates";
import { bankBalance, canBuy, closeWeek, copyGoals, goalsOfWeek, goalTarget, isLive, weeksToClose } from "@/domain/goals";
import { newId } from "@/domain/ids";
import { NOTE_MAX, noteToTask, type TidySuggestion } from "@/domain/notes";
import { parseQuickAdd, splitItems } from "@/domain/parse";
import { proposeDayPlan, shiftItem } from "@/domain/planner";
import { CATEGORY_IDS, SEED_TIME } from "@/domain/seed";
import { firstDue, isOpen, nextDue, nextOrder } from "@/domain/tasks";
import type {
  Category, ChecklistItem, CollName, DateKey, DayPlan, DocMeta, Goal, GoalKind, ID, Moment, MomentException, Note, NoteSource,
  OnceMoment, PrepCheck, PrepStep, Purchase, Reward, Session, Settings, SmartListId, TabId, Task, TaskList, ThemePrefs,
  TimerState, WeekKey,
} from "@/domain/types";
import { store } from "./instance";
import { occurrencesForDay } from "./selectors";
import type { Tx } from "./store";

const fresh = (id: string): DocMeta => {
  const now = new Date().toISOString();
  return { id, createdAt: now, updatedAt: now, deletedAt: null };
};

const t = <R>(fn: (tx: Tx) => R, opts?: { undo?: string; toast?: string }) => store.transact(fn, opts);
const db = () => store.getState().db;

export type NewTask = Partial<Omit<Task, keyof DocMeta>> & { title: string };

function makeTask(tx: Tx, input: NewTask): Task {
  const task: Task = {
    ...fresh(newId("task")),
    title: input.title.trim(),
    notes: input.notes ?? "",
    listId: input.listId ?? null,
    priority: input.priority ?? null,
    due: input.due ?? null,
    dueTime: input.dueTime ?? null,
    estimateMin: input.estimateMin ?? null,
    energy: input.energy ?? null,
    recurrence: input.recurrence ?? null,
    checklist: input.checklist ?? [],
    doneAt: null,
    order: input.order ?? nextOrder(tx.db.tasks),
  };
  return tx.put("tasks", task);
}

function makeAppointment(tx: Tx, input: { title: string; date: DateKey; start: string; end?: string | null; notes?: string }): OnceMoment {
  const m: OnceMoment = {
    ...fresh(newId("mom")),
    kind: "once",
    date: input.date,
    title: input.title,
    categoryId: CATEGORY_IDS.afspraak,
    icon: null,
    color: null,
    start: input.start,
    end: input.end ?? fromMin(toMin(input.start) + 60),
    allDay: false,
    notes: input.notes ?? "",
    prep: [],
    remindAtStart: true,
  };
  return tx.put("moments", m);
}

const parseCtx = () => {
  const now = new Date();
  return { today: todayKey(now), nowMin: now.getHours() * 60 + now.getMinutes(), lists: Object.values(db().lists).filter((l) => !l.deletedAt) };
};

const intIn = (n: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(Number.isFinite(n) ? n : min)));

export type NewGoal = { title: string; kind: GoalKind; target: number; points: number };
export type SavedAs = { kind: "note" | "task" | "appointment"; title: string; due: DateKey | null };

export type QuickAddContext = { listId?: ID | null; smart?: SmartListId | null; date?: DateKey | null };
export type QuickAddResult = { kind: "task" | "moment" | "items"; count: number; title: string; due: DateKey | null };

export const actions = {
  // ---- Tasks ---------------------------------------------------------------
  addTask(input: NewTask): Task {
    return t((tx) => makeTask(tx, input));
  },

  /** Natural-language add from the quick-add bar, widget or voice. */
  quickAdd(text: string, ctx: QuickAddContext = {}): QuickAddResult | null {
    const raw = text.trim();
    if (!raw) return null;
    const now = new Date();
    const today = todayKey(now);
    const lists = Object.values(db().lists).filter((l) => !l.deletedAt);
    const ctxList = ctx.listId ? db().lists[ctx.listId] : undefined;

    // Shopping lists: "melk, eieren en brood" → three items.
    if (ctxList && !ctxList.deletedAt && ctxList.kind === "shopping" && !/[#!]|\d{1,2}[:.]\d{2}/.test(raw)) {
      const items = splitItems(raw);
      t((tx) => {
        let order = nextOrder(tx.db.tasks);
        for (const title of items) makeTask(tx, { title, listId: ctxList.id, order: order++ });
      });
      return { kind: "items", count: items.length, title: items.join(", "), due: null };
    }

    const p = parseQuickAdd(raw, { today, nowMin: now.getHours() * 60 + now.getMinutes(), lists });
    if (!p.title) return null;

    if (p.kind === "moment" && p.due && p.dueTime) {
      const end = p.endTime ?? fromMin(toMin(p.dueTime) + (p.estimateMin ?? 60));
      const m: OnceMoment = {
        ...fresh(newId("mom")),
        kind: "once",
        date: p.due,
        title: p.title,
        categoryId: CATEGORY_IDS.afspraak,
        icon: null,
        color: null,
        start: p.dueTime,
        end,
        allDay: false,
        notes: "",
        prep: [],
        remindAtStart: true,
      };
      t((tx) => tx.put("moments", m), { undo: "Afspraak toegevoegd" });
      return { kind: "moment", count: 1, title: p.title, due: p.due };
    }

    let listId = p.listId ?? ctx.listId ?? null;
    return t(
      (tx) => {
        if (p.unknownList) {
          const name = p.unknownList[0].toLocaleUpperCase("nl") + p.unknownList.slice(1);
          const l: TaskList = { ...fresh(newId("list")), name, icon: "tag", color: null, kind: "tasks", order: Object.keys(tx.db.lists).length + 1 };
          tx.put("lists", l);
          listId = l.id;
        }
        let due = p.due;
        if (!due && !p.someday && !p.recurrence) {
          if (ctx.date) due = ctx.date;
          else if (ctx.smart === "vandaag") due = today;
          else if (ctx.smart === "binnenkort") due = addDays(today, 1);
        }
        if (p.recurrence && !due) due = firstDue(p.recurrence, today);
        const task = makeTask(tx, {
          title: p.title,
          listId,
          priority: p.priority,
          due,
          dueTime: p.dueTime,
          estimateMin: p.estimateMin,
          recurrence: p.recurrence,
        });
        return { kind: "task" as const, count: 1, title: task.title, due: task.due };
      },
      { undo: "Taak toegevoegd" },
    );
  },

  updateTask(id: ID, patch: Partial<Task>) {
    t((tx) => tx.patch<Task>("tasks", id, patch));
  },

  /** Complete / reopen. A completed recurring task spawns its next occurrence. */
  toggleTask(id: ID) {
    const task = db().tasks[id];
    if (!task || task.deletedAt) return;
    if (task.doneAt) {
      t((tx) => tx.patch<Task>("tasks", id, { doneAt: null }));
      return;
    }
    const today = todayKey();
    t(
      (tx) => {
        tx.patch<Task>("tasks", id, { doneAt: tx.now });
        if (task.recurrence) {
          makeTask(tx, {
            ...task,
            title: task.title,
            due: nextDue(task.recurrence, task.due, today),
            checklist: task.checklist.map((c) => ({ ...c, id: newId("chk"), done: false })),
            order: task.order,
          });
        }
      },
      { undo: task.recurrence ? "Afgerond · volgende staat klaar" : "Taak afgerond" },
    );
  },

  deleteTask(id: ID) {
    t((tx) => tx.remove("tasks", id), { undo: "Taak verwijderd" });
  },

  setDue(id: ID, due: DateKey | null, dueTime?: string | null) {
    t((tx) => tx.patch<Task>("tasks", id, { due, ...(dueTime !== undefined ? { dueTime } : {}) }), { undo: due ? "Datum aangepast" : "Naar Ooit verplaatst" });
  },

  moveToList(id: ID, listId: ID | null) {
    t((tx) => tx.patch<Task>("tasks", id, { listId }));
  },

  /** Persist a manual order for the given ids (top → bottom). */
  reorderTasks(ids: ID[]) {
    t((tx) => ids.forEach((id, i) => tx.patch<Task>("tasks", id, { order: i + 1 })));
  },

  toggleChecklistItem(taskId: ID, itemId: ID) {
    const task = db().tasks[taskId];
    if (!task) return;
    t((tx) => tx.patch<Task>("tasks", taskId, { checklist: task.checklist.map((c) => (c.id === itemId ? { ...c, done: !c.done } : c)) }));
  },

  addChecklistItem(taskId: ID, title: string) {
    const task = db().tasks[taskId];
    if (!task || !title.trim()) return;
    const item: ChecklistItem = { id: newId("chk"), title: title.trim(), done: false };
    t((tx) => tx.patch<Task>("tasks", taskId, { checklist: [...task.checklist, item] }));
  },

  removeChecklistItem(taskId: ID, itemId: ID) {
    const task = db().tasks[taskId];
    if (!task) return;
    t((tx) => tx.patch<Task>("tasks", taskId, { checklist: task.checklist.filter((c) => c.id !== itemId) }));
  },

  /** Shopping lists: remove ticked items. */
  clearDone(listId: ID) {
    const done = Object.values(db().tasks).filter((x) => x.listId === listId && x.doneAt && !x.deletedAt);
    if (!done.length) return;
    t((tx) => done.forEach((x) => tx.remove("tasks", x.id)), { undo: `${done.length} afgevinkt${done.length === 1 ? "" : "e"} opgeruimd` });
  },

  // ---- Lists ---------------------------------------------------------------
  addList(name: string, icon = "tag", kind: TaskList["kind"] = "tasks", color: string | null = null): TaskList {
    return t((tx) => {
      const order = Math.max(0, ...Object.values(tx.db.lists).map((l) => l.order)) + 1;
      return tx.put("lists", { ...fresh(newId("list")), name: name.trim() || "Nieuwe lijst", icon, color, kind, order });
    });
  },

  updateList(id: ID, patch: Partial<TaskList>) {
    t((tx) => tx.patch<TaskList>("lists", id, patch));
  },

  deleteList(id: ID) {
    const tasks = Object.values(db().tasks).filter((x) => x.listId === id && !x.deletedAt);
    t(
      (tx) => {
        tx.remove("lists", id);
        tasks.forEach((x) => tx.remove("tasks", x.id));
      },
      { undo: "Lijst verwijderd" },
    );
  },

  reorderLists(ids: ID[]) {
    t((tx) => ids.forEach((id, i) => tx.patch<TaskList>("lists", id, { order: i + 1 })));
  },

  // ---- Categories ------------------------------------------------------------
  addCategory(name: string, color: string, icon = "tag"): Category {
    return t((tx) => {
      const order = Math.max(0, ...Object.values(tx.db.categories).map((c) => c.order)) + 1;
      return tx.put("categories", { ...fresh(newId("cat")), name: name.trim() || "Categorie", color, icon, order });
    });
  },

  updateCategory(id: ID, patch: Partial<Category>) {
    t((tx) => tx.patch<Category>("categories", id, patch));
  },

  deleteCategory(id: ID) {
    t((tx) => tx.remove("categories", id), { undo: "Categorie verwijderd" });
  },

  // ---- Agenda --------------------------------------------------------------
  addMoment(m: Omit<Moment, keyof DocMeta>): Moment {
    return t((tx) => tx.put("moments", { ...fresh(newId("mom")), ...m } as Moment), { undo: m.kind === "routine" ? "Vast blok toegevoegd" : "Afspraak toegevoegd" });
  },

  updateMoment(id: ID, patch: Partial<Moment>) {
    t((tx) => tx.patch<Moment>("moments", id, patch as Partial<Moment>));
  },

  deleteMoment(id: ID) {
    const m = db().moments[id];
    t((tx) => tx.remove("moments", id), { undo: m?.kind === "routine" ? "Vast blok verwijderd" : "Afspraak verwijderd" });
  },

  /**
   * Change one occurrence. scope "this" writes an exception for this week only;
   * scope "all" edits the moment itself (a routine moved to another weekday
   * swaps that weekday).
   */
  editOccurrence(key: string, change: NonNullable<MomentException["change"]>, scope: "this" | "all") {
    const ref = parseOccurrenceKey(key);
    const m = ref ? db().moments[ref.momentId] : undefined;
    if (!ref || !m) return;
    if (m.kind === "once" || scope === "all") {
      const patch: Partial<Moment> = {};
      if (change.start) patch.start = change.start;
      if (change.end) patch.end = change.end;
      if (change.title !== undefined) patch.title = change.title;
      if (change.notes !== undefined) patch.notes = change.notes;
      if (change.date) {
        if (m.kind === "once") (patch as Partial<OnceMoment>).date = change.date;
        else {
          const from = weekdayOf(ref.date);
          const to = weekdayOf(change.date);
          (patch as Partial<Extract<Moment, { kind: "routine" }>>).weekdays = [...new Set(m.weekdays.map((w) => (w === from ? to : w)))].sort((a, b) => a - b);
        }
      }
      t((tx) => tx.patch<Moment>("moments", m.id, patch), { undo: "Aangepast" });
      return;
    }
    const existing = Object.values(db().exceptions).find((e) => !e.deletedAt && e.momentId === m.id && e.date === ref.date);
    t(
      (tx) => {
        const ex: MomentException = existing
          ? { ...existing, skip: false, change: { ...(existing.change ?? {}), ...change } }
          : { ...fresh(newId("exc")), momentId: m.id, date: ref.date, skip: false, change };
        tx.put("exceptions", ex);
      },
      { undo: "Alleen deze week aangepast" },
    );
  },

  skipOccurrence(key: string) {
    const ref = parseOccurrenceKey(key);
    const m = ref ? db().moments[ref.momentId] : undefined;
    if (!ref || !m) return;
    if (m.kind === "once") return actions.deleteMoment(m.id);
    const existing = Object.values(db().exceptions).find((e) => !e.deletedAt && e.momentId === m.id && e.date === ref.date);
    t(
      (tx) => tx.put("exceptions", existing ? { ...existing, skip: true } : { ...fresh(newId("exc")), momentId: m.id, date: ref.date, skip: true, change: null }),
      { undo: "Deze keer overgeslagen" },
    );
  },

  /** Undo all per-week changes of one occurrence. */
  resetOccurrence(key: string) {
    const ref = parseOccurrenceKey(key);
    if (!ref) return;
    const list = Object.values(db().exceptions).filter((e) => !e.deletedAt && e.momentId === ref.momentId && e.date === ref.date);
    t((tx) => list.forEach((e) => tx.remove("exceptions", e.id)), { undo: "Terug naar vaste week" });
  },

  togglePrep(occurrenceKey: string, stepId: ID) {
    const cur = db().prepChecks[occurrenceKey];
    const done = cur && !cur.deletedAt ? cur.done : [];
    const next = done.includes(stepId) ? done.filter((d) => d !== stepId) : [...done, stepId];
    t((tx) => tx.put("prepChecks", { ...(cur ?? fresh(occurrenceKey)), deletedAt: null, done: next } as PrepCheck));
  },

  setPrepSteps(momentId: ID, prep: PrepStep[]) {
    t((tx) => tx.patch<Moment>("moments", momentId, { prep } as Partial<Moment>));
  },

  // ---- Day plan ------------------------------------------------------------
  proposePlan(date: DateKey = todayKey()): DayPlan {
    const state = db();
    const occ = occurrencesForDay(state, date);
    const tasks = Object.values(state.tasks).filter((x) => isOpen(x) && x.due && x.due <= date);
    const res = proposeDayPlan({ date, nowMs: Date.now(), occurrences: occ, tasks, settings: state.meta.settings }, () => newId("pi"));
    const existing = state.dayPlans[date];
    const plan: DayPlan = { ...(existing ?? fresh(date)), deletedAt: null, date, status: "draft", items: res.items };
    t((tx) => tx.put("dayPlans", plan));
    return plan;
  },

  acceptPlan(date: DateKey = todayKey()) {
    t((tx) => tx.patch<DayPlan>("dayPlans", date, { status: "accepted" }), { toast: "Dagplan staat vast" });
  },

  dismissPlan(date: DateKey = todayKey()) {
    t((tx) => tx.patch<DayPlan>("dayPlans", date, { status: "dismissed" }), { undo: "Dagplan verborgen" });
  },

  shiftPlanItem(date: DateKey, itemId: ID, deltaMin: number) {
    const plan = db().dayPlans[date];
    if (!plan) return;
    t((tx) => tx.patch<DayPlan>("dayPlans", date, { items: shiftItem(plan.items, itemId, deltaMin) }));
  },

  removePlanItem(date: DateKey, itemId: ID) {
    const plan = db().dayPlans[date];
    if (!plan) return;
    t((tx) => tx.patch<DayPlan>("dayPlans", date, { items: plan.items.filter((i) => i.id !== itemId) }), { undo: "Uit dagplan gehaald" });
  },

  // ---- Timer ---------------------------------------------------------------
  startTimer(opts: { label: string; minutes: number; taskId?: ID | null; occurrenceKey?: string | null; icon?: string | null }): TimerState {
    const now = Date.now();
    const minutes = Math.max(1, Math.min(600, Math.round(opts.minutes)));
    const timer: TimerState = {
      sessionId: newId("ses"),
      label: opts.label,
      icon: opts.icon ?? null,
      taskId: opts.taskId ?? null,
      occurrenceKey: opts.occurrenceKey ?? null,
      durationMin: minutes,
      status: "running",
      startedMs: now,
      endsMs: now + minutes * 60_000,
      remainingMs: minutes * 60_000,
    };
    t((tx) => tx.setTimer(timer));
    return timer;
  },

  pauseTimer() {
    const cur = db().meta.timer.timer;
    if (!cur || cur.status !== "running") return;
    t((tx) => tx.setTimer({ ...cur, status: "paused", remainingMs: Math.max(0, cur.endsMs - Date.now()) }));
  },

  resumeTimer() {
    const cur = db().meta.timer.timer;
    if (!cur || cur.status !== "paused") return;
    t((tx) => tx.setTimer({ ...cur, status: "running", endsMs: Date.now() + cur.remainingMs }));
  },

  extendTimer(minutes = 5) {
    const cur = db().meta.timer.timer;
    if (!cur) return;
    const add = minutes * 60_000;
    t((tx) =>
      tx.setTimer(
        cur.status === "running"
          ? { ...cur, durationMin: cur.durationMin + minutes, endsMs: Math.max(cur.endsMs, Date.now()) + add }
          : { ...cur, durationMin: cur.durationMin + minutes, remainingMs: cur.remainingMs + add },
      ),
    );
  },

  /** End the timer. completed=true when time ran out (or "Klaar"), false when stopped early. */
  stopTimer(completed: boolean, opts: { completeTask?: boolean } = {}) {
    const cur = db().meta.timer.timer;
    if (!cur) return;
    const now = Date.now();
    const remaining = cur.status === "running" ? Math.max(0, cur.endsMs - now) : cur.remainingMs;
    const focused = Math.max(0, Math.round((cur.durationMin * 60_000 - remaining) / 60_000));
    t(
      (tx) => {
        if (focused >= 1) {
          const s: Session = {
            ...fresh(cur.sessionId),
            label: cur.label,
            taskId: cur.taskId,
            startedAt: new Date(cur.startedMs).toISOString(),
            endedAt: new Date(now).toISOString(),
            minutes: completed ? cur.durationMin : focused,
            completed,
          };
          tx.put("sessions", s);
        }
        tx.setTimer(null);
      },
      { toast: completed ? `Klaar · ${cur.durationMin} min ${cur.label}` : focused >= 1 ? `Gestopt na ${focused} min` : undefined },
    );
    // Completing through toggleTask keeps recurrence (next one appears) and Undo.
    if (opts.completeTask && cur.taskId) {
      const task = db().tasks[cur.taskId];
      if (task && !task.deletedAt && !task.doneAt) actions.toggleTask(task.id);
    }
  },

  /** Take over a timer state changed outside the app (widget / notification). */
  adoptTimer(timer: TimerState | null, ended: { completed: boolean; focusedMin: number } | null) {
    if (ended && timer) {
      const minutes = ended.completed ? timer.durationMin : Math.max(0, Math.round(ended.focusedMin));
      t(
        (tx) => {
          if (minutes >= 1 && !tx.get("sessions", timer.sessionId)) {
            const s: Session = {
              ...fresh(timer.sessionId),
              label: timer.label,
              taskId: timer.taskId,
              startedAt: new Date(timer.startedMs).toISOString(),
              endedAt: tx.now,
              minutes,
              completed: ended.completed,
            };
            tx.put("sessions", s);
          }
          tx.setTimer(null);
        },
        { toast: ended.completed ? `Klaar · ${timer.durationMin} min ${timer.label}` : undefined },
      );
      return;
    }
    t((tx) => tx.setTimer(timer));
  },

  // ---- Notities ------------------------------------------------------------
  addNote(text: string, source: NoteSource = "typed"): Note | null {
    const clean = text.trim().slice(0, NOTE_MAX);
    if (!clean) return null;
    return t((tx) => tx.put<Note>("notes", { ...fresh(newId("note")), text: clean, source, taskId: null }), { toast: "Notitie bewaard" });
  },

  updateNote(id: ID, text: string) {
    const clean = text.trim().slice(0, NOTE_MAX);
    if (!clean) return;
    t((tx) => tx.patch<Note>("notes", id, { text: clean }));
  },

  deleteNote(id: ID) {
    t((tx) => tx.remove("notes", id), { undo: "Notitie verwijderd" });
  },

  /** "Maak taak": one tap; the note stays, linked to its task (undo removes the task again). */
  noteToTask(id: ID): Task | null {
    const note = db().notes[id];
    if (!isLive(note) || typeof note.text !== "string") return null;
    const linked = note.taskId ? db().tasks[note.taskId] : undefined;
    if (linked && !linked.deletedAt) return linked;
    const input = noteToTask(note.text, parseCtx());
    if (!input) return null;
    return t(
      (tx) => {
        const task = makeTask(tx, input);
        tx.patch<Note>("notes", id, { taskId: task.id });
        return task;
      },
      { undo: "Taak gemaakt" },
    );
  },

  /** Save the (edited) tidy suggestion as a note, a task or an appointment. */
  saveSuggestion(s: TidySuggestion, source: NoteSource): SavedAs | null {
    const text = s.text.trim().slice(0, NOTE_MAX);
    const title = (s.title ?? "").trim();
    if (s.kind === "appointment" && title && s.date && s.time) {
      t((tx) => makeAppointment(tx, { title, date: s.date!, start: s.time!, end: s.endTime, notes: text !== title ? text : "" }), { undo: "Afspraak toegevoegd" });
      return { kind: "appointment", title, due: s.date };
    }
    if (s.kind === "task" && title) {
      const task = t((tx) => makeTask(tx, { title, notes: text !== title ? text : "", due: s.date, dueTime: s.date ? s.time : null }), { undo: "Taak toegevoegd" });
      return { kind: "task", title: task.title, due: task.due };
    }
    const note = actions.addNote(text, source);
    return note ? { kind: "note", title: text.split("\n")[0], due: null } : null;
  },

  // ---- Weekdoelen ------------------------------------------------------------
  addGoal(week: WeekKey, input: NewGoal): Goal | null {
    const title = input.title.trim();
    if (!title || !isWeekKey(week)) return null;
    return t((tx) => {
      const order = Math.max(0, ...goalsOfWeek(tx.db.goals, week).map((g) => g.order)) + 1;
      const kind: GoalKind = input.kind === "count" ? "count" : "check";
      return tx.put<Goal>("goals", {
        ...fresh(newId("goal")),
        week,
        title,
        kind,
        target: kind === "check" ? 1 : intIn(input.target, 1, 99),
        done: 0,
        points: intIn(input.points, 0, 1000),
        order,
      });
    });
  },

  updateGoal(id: ID, patch: Partial<NewGoal>) {
    t((tx) => {
      const g = tx.get<Goal>("goals", id);
      if (!g) return;
      const kind: GoalKind = (patch.kind ?? g.kind) === "count" ? "count" : "check";
      const target = kind === "check" ? 1 : intIn(patch.target ?? g.target, 1, 99);
      tx.put<Goal>("goals", {
        ...g,
        title: patch.title?.trim() || g.title,
        kind,
        target,
        done: kind === "check" ? Math.min(1, g.done) : g.done,
        points: patch.points !== undefined ? intIn(patch.points, 0, 1000) : g.points,
      });
    });
  },

  /** +1 / −1 on a count goal; a check goal toggles. */
  stepGoal(id: ID, delta: 1 | -1) {
    t((tx) => {
      const g = tx.get<Goal>("goals", id);
      if (!g || g.deletedAt) return;
      const done = g.kind === "check" ? (g.done >= 1 ? 0 : 1) : Math.max(0, Math.min(99, Math.floor(g.done) + delta));
      if (done !== g.done) tx.put<Goal>("goals", { ...g, done });
    });
  },

  deleteGoal(id: ID) {
    t((tx) => tx.remove("goals", id), { undo: "Doel verwijderd" });
  },

  /** "Neem vorige week over": last week's goals (titles, targets, points), progress at 0. */
  copyLastWeek(week: WeekKey): number {
    const todo = copyGoals(db().goals, week);
    if (!todo.length) return 0;
    t(
      (tx) => {
        let order = Math.max(0, ...goalsOfWeek(tx.db.goals, week).map((g) => g.order));
        for (const g of todo) tx.put<Goal>("goals", { ...fresh(newId("goal")), week, ...g, target: goalTarget(g), done: 0, order: ++order });
      },
      { undo: todo.length === 1 ? "1 doel overgenomen" : `${todo.length} doelen overgenomen` },
    );
    return todo.length;
  },

  /** Close every finished week that has goals but no result yet. Never rewrites a closed week. */
  closeWeeks(today: DateKey = todayKey()): WeekKey[] {
    const due = weeksToClose(db().goals, db().weeks, today);
    if (!due.length) return [];
    return t((tx) => {
      const nowIso = new Date().toISOString();
      const closed: WeekKey[] = [];
      for (const week of due) {
        if (tx.get("weeks", week)) continue;
        tx.put("weeks", closeWeek(goalsOfWeek(tx.db.goals, week), tx.settings().goals, week, nowIso));
        closed.push(week);
      }
      return closed;
    });
  },

  addReward(title: string, cost: number, icon: string | null = null): Reward | null {
    const clean = title.trim();
    if (!clean) return null;
    return t((tx) => {
      const order = Math.max(0, ...Object.values(tx.db.rewards).filter(isLive).map((r) => r.order)) + 1;
      return tx.put<Reward>("rewards", { ...fresh(newId("reward")), title: clean, cost: intIn(cost, 1, 100_000), icon, order });
    });
  },

  updateReward(id: ID, patch: { title?: string; cost?: number }) {
    t((tx) => {
      const r = tx.get<Reward>("rewards", id);
      if (!r) return;
      tx.put<Reward>("rewards", { ...r, title: patch.title?.trim() || r.title, cost: patch.cost !== undefined ? intIn(patch.cost, 1, 100_000) : r.cost });
    });
  },

  deleteReward(id: ID) {
    t((tx) => tx.remove("rewards", id), { undo: "Beloning verwijderd" });
  },

  /** Buy a reward from the spaarpot. Null when there are not enough points. */
  buyReward(id: ID): Purchase | null {
    const r = db().rewards[id];
    if (!isLive(r)) return null;
    if (!canBuy(bankBalance(db().weeks, db().purchases), r.cost)) return null;
    return t((tx) => tx.put<Purchase>("purchases", { ...fresh(newId("buy")), rewardId: r.id, title: r.title, cost: r.cost }), { undo: `${r.title} gekocht` });
  },

  /** Undo a purchase: the points go back into the spaarpot. */
  refundPurchase(id: ID) {
    t((tx) => tx.remove("purchases", id), { undo: "Punten teruggezet" });
  },

  // ---- Settings ------------------------------------------------------------
  /** `onboarded` and `notify.enabled` are device-local: they never stamp the synced settings doc. */
  updateSettings(patch: Partial<Settings>) {
    store.updateSettings(patch);
  },

  setTheme(patch: Partial<ThemePrefs>) {
    t((tx) => tx.setSettings({ theme: { ...tx.settings().theme, ...patch } }));
  },

  setTabs(tabs: TabId[]) {
    const clean = [...new Set(tabs.filter((x) => x !== "meer"))].slice(0, 4);
    t((tx) => tx.setSettings({ tabs: clean }));
  },

  setEnergy(energy: Settings["energy"]) {
    t((tx) => tx.setSettings({ energy }));
  },

  // ---- Trash & data --------------------------------------------------------
  restore(coll: CollName, id: ID) {
    t((tx) => tx.restore(coll, id), { toast: "Teruggezet" });
  },

  /** "Definitief verwijderen": back-date the tombstone so housekeeping drops it after sync. */
  purge(coll: CollName, id: ID) {
    t((tx) => {
      const d = tx.get(coll, id);
      if (d?.deletedAt) tx.put(coll, { ...d, deletedAt: SEED_TIME });
    });
  },

  undo() {
    store.undo();
  },
};

/** The occurrence for a key, using the current db (UI helper). */
export function occurrenceByKey(key: string) {
  return findOccurrence(db(), key);
}

export const todayDateKey = () => dateKey(new Date());
