// Builds what the Android side needs while the app is closed: today's items
// for the widget, "Wat nu?" for the next 12 hours, reminders for 48 hours and
// the theme colours. Pure apart from the clock passed in.
import { agendaReminders, occurrencesBetween, type Reminder } from "@/domain/agenda";
import { minutesLabel, soonAt } from "@/domain/countdown";
import { addDays, at, dateKey, formatLong } from "@/domain/dates";
import { nextSteps, type NextStep } from "@/domain/next";
import { themeTokens } from "@/domain/palette";
import { winddownTimeline } from "@/domain/planner";
import { isOpen, smartListOf } from "@/domain/tasks";
import type { Collections, Task } from "@/domain/types";
import type { NativeItem, NativeSnapshot, NativeStep } from "./bridge";

const toStep = (s: NextStep | null): NativeStep | null =>
  s && {
    id: s.id,
    kind: s.kind,
    title: s.title,
    reason: s.reason,
    icon: s.icon,
    color: s.color,
    minutes: s.minutes,
    taskId: s.taskId,
    occurrenceKey: s.occurrenceKey,
    stepId: s.stepId,
  };

const taskIconOf = (t: Task, db: Collections) => {
  const l = t.listId ? db.lists[t.listId] : undefined;
  return l && !l.deletedAt ? l.icon : "check-circle";
};

/** Reminders for the next 48 hours: agenda prep/start, "zo meteen", timed tasks, the morning plan and wind-down. */
export function buildReminders(db: Collections, nowMs: number, occ?: ReturnType<typeof occurrencesBetween>): Reminder[] {
  const settings = db.meta.settings;
  if (!settings.notify.enabled) return [];
  const today = dateKey(new Date(nowMs));
  const tomorrow = addDays(today, 1);
  occ ??= occurrencesBetween(db, today, addDays(today, 2));
  const tasks = Object.values(db.tasks);
  const taskIcon = (t: Task) => taskIconOf(t, db);
  const horizon = nowMs + 48 * 3_600_000;
  const reminders: Reminder[] = agendaReminders(occ, nowMs, horizon, { prep: settings.notify.prep, start: settings.notify.start });
  // Tasks with a time today/tomorrow.
  for (const t of tasks) {
    if (!isOpen(t) || !t.due || !t.dueTime || (t.due !== today && t.due !== tomorrow)) continue;
    const ms = at(t.due, t.dueTime);
    if (ms <= nowMs || ms > horizon) continue;
    reminders.push({ id: `task:${t.id}`, kind: "task", atMs: ms, title: t.title, body: `Gepland om ${t.dueTime}`, occurrenceKey: null, stepId: null, taskId: t.id, icon: taskIcon(t), color: null });
  }
  // "Zo meteen": leadMin before timed tasks and appointments with a start reminder.
  if (settings.countdown.notify) {
    const lead = settings.countdown.leadMin;
    // A prep step that fires at (nearly) the same moment already says it.
    const prepAt = reminders.filter((r) => r.kind === "prep").map((r) => ({ key: r.occurrenceKey, at: r.atMs }));
    const soon = (startMs: number) => {
      const ms = soonAt(startMs, nowMs, lead);
      return ms !== null && ms <= horizon ? ms : null;
    };
    const body = (time: string) => `Begint over ${minutesLabel(lead)}, om ${time}`;
    for (const o of occ) {
      if (o.allDay || !o.remindAtStart) continue;
      const ms = soon(o.startMs);
      if (ms === null || prepAt.some((p) => p.key === o.key && Math.abs(p.at - ms) <= 2 * 60_000)) continue;
      reminders.push({ id: `soon:${o.key}`, kind: "soon", atMs: ms, title: o.title, body: body(o.start), occurrenceKey: o.key, stepId: null, taskId: null, icon: o.icon, color: o.color, startMs: o.startMs });
    }
    for (const t of tasks) {
      if (!isOpen(t) || !t.due || !t.dueTime || (t.due !== today && t.due !== tomorrow)) continue;
      const start = at(t.due, t.dueTime);
      const ms = soon(start);
      if (ms === null) continue;
      reminders.push({ id: `soon:task:${t.id}`, kind: "soon", atMs: ms, title: t.title, body: body(t.dueTime), occurrenceKey: null, stepId: null, taskId: t.id, icon: taskIcon(t), color: null, startMs: start });
    }
  }
  // Morning: "je dag staat klaar".
  if (settings.morningPlan.enabled && settings.notify.morning) {
    for (const day of [today, tomorrow]) {
      const ms = at(day, settings.morningPlan.time);
      if (ms <= nowMs) continue;
      const dayOcc = occ.filter((o) => o.date === day && !o.allDay);
      const open = tasks.filter((t) => isOpen(t) && t.due && t.due <= day).length;
      const first = dayOcc[0];
      const parts = [
        dayOcc.length ? `${dayOcc.length} ${dayOcc.length === 1 ? "afspraak" : "afspraken"}${first ? `, eerste om ${first.start}` : ""}` : "Geen afspraken",
        open ? `${open} ${open === 1 ? "taak" : "taken"}` : null,
      ].filter(Boolean);
      reminders.push({ id: `morning:${day}`, kind: "morning", atMs: ms, title: "Je dagplan staat klaar", body: `${parts.join(" · ")}. Tik om te plannen.`, occurrenceKey: null, stepId: null, taskId: null, icon: "sun-horizon", color: null });
      break;
    }
  }
  // Wind-down.
  if (settings.winddown.enabled && settings.winddown.remind) {
    for (const day of [today, tomorrow]) {
      for (const w of winddownTimeline(day, settings)) {
        if (w.atMs <= nowMs || w.atMs > horizon) continue;
        reminders.push({ id: `wd:${day}:${w.step.id}`, kind: "winddown", atMs: w.atMs, title: w.step.title, body: `Afbouwen · slapen om ${settings.sleep}`, occurrenceKey: null, stepId: null, taskId: null, icon: w.step.icon, color: null });
      }
    }
  }
  reminders.sort((a, b) => a.atMs - b.atMs);
  return reminders;
}

export function buildSnapshot(db: Collections, nowMs: number): NativeSnapshot {
  const now = new Date(nowMs);
  const today = dateKey(now);
  const tomorrow = addDays(today, 1);
  const settings = db.meta.settings;
  const tokens = themeTokens(settings.theme);
  const occ = occurrencesBetween(db, today, addDays(today, 2));
  const occToday = occ.filter((o) => o.date === today);
  const tasks = Object.values(db.tasks);
  const lists = db.lists;

  // ---- Today list (agenda + tasks), widget-ready ----
  const items: NativeItem[] = [];
  for (const o of occToday) {
    items.push({
      id: `occ:${o.key}`,
      kind: "moment",
      title: o.title,
      time: o.allDay ? "Hele dag" : `${o.start}–${o.end}`,
      startMs: o.allDay ? null : o.startMs,
      endMs: o.allDay ? null : o.endMs,
      icon: o.icon,
      color: o.color,
      done: !o.allDay && o.endMs <= nowMs,
      overdue: false,
      taskId: null,
      occurrenceKey: o.key,
    });
  }
  const todayTasks = tasks.filter((t) => !t.deletedAt && t.due && smartListOf(t, today) === "vandaag" && (isOpen(t) || (t.doneAt && dateKey(new Date(t.doneAt)) === today)));
  const taskIcon = (t: Task) => taskIconOf(t, db);
  for (const t of todayTasks) {
    items.push({
      id: `task:${t.id}`,
      kind: "task",
      title: t.title,
      time: t.dueTime,
      startMs: t.dueTime ? at(today, t.dueTime) : null,
      endMs: null,
      icon: taskIcon(t),
      color: t.listId ? lists[t.listId]?.color ?? null : null,
      done: !!t.doneAt,
      overdue: !t.doneAt && !!t.due && t.due < today,
      taskId: t.id,
      occurrenceKey: null,
    });
  }
  items.sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    const am = a.startMs ?? Number.MAX_SAFE_INTEGER;
    const bm = b.startMs ?? Number.MAX_SAFE_INTEGER;
    return am - bm || (a.overdue === b.overdue ? 0 : a.overdue ? -1 : 1);
  });

  // ---- Wat nu? timeline (every 15 minutes, 12 hours ahead) ----
  const plan = db.dayPlans[today] && !db.dayPlans[today].deletedAt ? db.dayPlans[today] : null;
  const timeline: NativeSnapshot["nextTimeline"] = [];
  const start = nowMs - (nowMs % (15 * 60_000));
  for (let i = 0; i < 48; i++) {
    const t = i === 0 ? nowMs : start + i * 15 * 60_000;
    const day = dateKey(new Date(t));
    const r = nextSteps({
      nowMs: t,
      occurrences: occ.filter((o) => o.date === day || o.date === addDays(day, 1)),
      tasks,
      lists,
      dayPlan: day === today ? plan : null,
      settings,
    });
    const step = toStep(r.top);
    const prev = timeline[timeline.length - 1];
    if (!prev || JSON.stringify(prev.step) !== JSON.stringify(step)) timeline.push({ from: t, step });
  }

  const reminders = buildReminders(db, nowMs, occ);

  const openToday = todayTasks.filter((t) => !t.doneAt);

  return {
    v: 1,
    at: nowMs,
    theme: {
      base: settings.theme.base,
      bg: tokens.bg,
      surface: tokens.surface,
      surface2: tokens.surface2,
      text: tokens.text,
      text2: tokens.text2,
      text3: tokens.text3,
      accent: tokens.accent,
      accent2: tokens.accent2,
      onAccent: tokens.onAccent,
    },
    date: today,
    dateLabel: formatLong(today).replace(/^./, (c) => c.toUpperCase()),
    today: items.slice(0, 40),
    counts: {
      open: openToday.length,
      overdue: openToday.filter((t) => t.due! < today).length,
      done: todayTasks.length - openToday.length,
      moments: occToday.length,
    },
    nextTimeline: timeline,
    timer: db.meta.timer.timer,
    timerAt: Date.parse(db.meta.timer.updatedAt) || 0,
    reminders: reminders.slice(0, 200),
    lists: Object.values(lists)
      .filter((l) => !l.deletedAt)
      .sort((a, b) => a.order - b.order)
      .map((l) => ({ id: l.id, name: l.name, icon: l.icon, color: l.color, kind: l.kind })),
    focusMinutes: settings.focusMinutes,
    notify: settings.notify,
  };
}
