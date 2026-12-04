"use client";
import { useMemo, useState } from "react";
import { prepEntries, prepProgress } from "@/domain/agenda";
import { dateKey, fromMin, hhmmOf, toMin } from "@/domain/dates";
import { isOpen } from "@/domain/tasks";
import type { DayPlan, Occurrence } from "@/domain/types";
import { native } from "@/native/bridge";
import { actions } from "@/store/actions";
import { useDb, useSettings } from "@/store/hooks";
import { Button, Check, cx, Icon, IconButton, Tag } from "@/ui/kit";

type Row = {
  key: string;
  startMin: number;
  time: string;
  title: string;
  meta: string;
  icon: string;
  color: string | null;
  kind: "moment" | "plan" | "task" | "prep" | "sleep" | "break";
  past: boolean;
  current: boolean;
  done: boolean;
  open?: () => void;
  check?: { checked: boolean; toggle: () => void; label: string };
  planItemId?: string;
};

export function DayTimeline({
  nowMs,
  today,
  occ2,
  occToday,
  plan,
  onOpenTask,
  onOpenOccurrence,
}: {
  nowMs: number;
  today: string;
  occ2: Occurrence[];
  occToday: Occurrence[];
  plan: DayPlan | null;
  onOpenTask: (id: string) => void;
  onOpenOccurrence: (key: string) => void;
}) {
  const db = useDb();
  const settings = useSettings();
  const [editing, setEditing] = useState(false);
  const nowMin = Math.floor((nowMs - new Date(nowMs).setHours(0, 0, 0, 0)) / 60_000);
  const livePlan = plan && plan.status !== "dismissed" ? plan : null;

  const rows: Row[] = useMemo(() => {
    const out: Row[] = [];
    for (const o of occToday) {
      if (o.allDay) continue;
      const p = prepProgress(o);
      const s = toMin(o.start);
      out.push({
        key: `occ:${o.key}`,
        startMin: s,
        time: `${o.start}–${o.end}`,
        title: o.title,
        meta: [o.kind === "routine" ? "Vast" : "Afspraak", p.total ? `voorbereiding ${p.done}/${p.total}` : null, o.changed ? "aangepast" : null].filter(Boolean).join(" · "),
        icon: o.icon ?? "calendar-blank",
        color: o.color,
        kind: "moment",
        past: o.endMs <= nowMs,
        current: o.startMs <= nowMs && nowMs < o.endMs,
        done: false,
        open: () => onOpenOccurrence(o.key),
      });
    }
    // Preparation steps that fall today (also for tomorrow's blocks).
    for (const o of occ2) {
      for (const e of prepEntries(o)) {
        if (dateKey(new Date(e.atMs)) !== today) continue;
        const key = o.key;
        const stepId = e.step.id;
        out.push({
          key: `prep:${o.key}:${e.step.id}`,
          startMin: Math.floor((e.atMs - new Date(e.atMs).setHours(0, 0, 0, 0)) / 60_000),
          time: hhmmOf(e.atMs),
          title: e.step.title,
          meta: `Voorbereiding ${o.title.toLocaleLowerCase("nl")}`,
          icon: e.step.remind ? "bell-ringing" : "check-circle",
          color: o.color,
          kind: "prep",
          past: e.atMs < nowMs - 30 * 60_000,
          current: false,
          done: e.done,
          check: { checked: e.done, label: `${e.step.title}: ${e.done ? "niet gedaan" : "gedaan"}`, toggle: () => actions.togglePrep(key, stepId) },
        });
      }
    }
    const planned = new Set<string>();
    if (livePlan) {
      for (const it of livePlan.items) {
        const s = toMin(it.start);
        const task = it.taskId ? db.tasks[it.taskId] : undefined;
        if (it.taskId) planned.add(it.taskId);
        const list = task?.listId ? db.lists[task.listId] : undefined;
        out.push({
          key: `plan:${it.id}`,
          startMin: s,
          time: `${it.start}–${fromMin(s + it.durationMin)}`,
          title: it.title,
          meta: it.kind === "break" ? "Pauze" : it.kind === "focus" ? "Focus" : ["Taak", list && !list.deletedAt ? list.name : null].filter(Boolean).join(" · "),
          icon: it.kind === "break" ? "coffee" : list && !list.deletedAt ? list.icon : "check-circle",
          color: null,
          kind: it.kind === "break" ? "break" : "plan",
          past: s + it.durationMin <= nowMin,
          current: s <= nowMin && nowMin < s + it.durationMin,
          done: !!task?.doneAt,
          open: task ? () => onOpenTask(task.id) : undefined,
          check: task && !task.deletedAt ? { checked: !!task.doneAt, label: `${task.title}: ${task.doneAt ? "terugzetten" : "afvinken"}`, toggle: () => actions.toggleTask(task.id) } : undefined,
          planItemId: it.id,
        });
      }
    }
    for (const t of Object.values(db.tasks)) {
      if (!t.dueTime || t.due !== today || t.deletedAt || planned.has(t.id)) continue;
      if (!isOpen(t) && !(t.doneAt && dateKey(new Date(t.doneAt)) === today)) continue;
      const list = t.listId ? db.lists[t.listId] : undefined;
      const s = toMin(t.dueTime);
      out.push({
        key: `task:${t.id}`,
        startMin: s,
        time: t.dueTime,
        title: t.title,
        meta: ["Taak", list && !list.deletedAt ? list.name : null, t.estimateMin ? `${t.estimateMin} min` : null].filter(Boolean).join(" · "),
        icon: list && !list.deletedAt ? list.icon : "check-circle",
        color: null,
        kind: "task",
        past: s < nowMin - 30,
        current: false,
        done: !!t.doneAt,
        open: () => onOpenTask(t.id),
        check: { checked: !!t.doneAt, label: `${t.title}: ${t.doneAt ? "terugzetten" : "afvinken"}`, toggle: () => actions.toggleTask(t.id) },
      });
    }
    if (settings.winddown.enabled) {
      const s = toMin(settings.sleep);
      out.push({ key: "sleep", startMin: s < toMin(settings.wake) ? s + 1440 : s, time: settings.sleep, title: "Naar bed", meta: `Slaapplanner · wekker ${settings.wake}`, icon: "bed", color: null, kind: "sleep", past: false, current: false, done: false });
    }
    return out.sort((a, b) => a.startMin - b.startMin || (a.kind === "moment" ? -1 : 1));
  }, [occToday, occ2, livePlan, db.tasks, db.lists, settings, today, nowMs, nowMin, onOpenOccurrence, onOpenTask]);

  const allDay = occToday.filter((o) => o.allDay);
  const nowIndex = rows.findIndex((r) => r.startMin > nowMin);
  const hasTasksToPlan = Object.values(db.tasks).some((t) => isOpen(t) && t.due && t.due <= today);

  return (
    <section aria-labelledby="je-dag" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 min-h-11">
        <h2 id="je-dag" className="label">
          <Icon name="path" size={16} />
          Je dag
        </h2>
        {livePlan ? (
          <Tag icon={livePlan.status === "accepted" ? "check-circle" : "sparkle"} className="text-text" style={{ minHeight: 30 }}>
            {livePlan.status === "accepted" ? "Goedgekeurd" : "Voorstel"}
          </Tag>
        ) : null}
        <div className="ml-auto flex items-center gap-1">
          {livePlan?.status === "draft" ? (
            <Button
              size="sm"
              variant="primary"
              icon="check"
              onClick={() => {
                native.haptic("success");
                actions.acceptPlan(today);
                setEditing(false);
              }}
            >
              Goedkeuren
            </Button>
          ) : null}
          {livePlan ? (
            <Button size="sm" variant={editing ? "tonal" : "ghost"} icon="pencil-simple" aria-pressed={editing} onClick={() => setEditing((e) => !e)}>
              {editing ? "Klaar" : "Aanpassen"}
            </Button>
          ) : hasTasksToPlan ? (
            <Button size="sm" variant="secondary" icon="sparkle" onClick={() => actions.proposePlan(today)}>
              Plan mijn dag
            </Button>
          ) : null}
        </div>
      </div>

      {editing && livePlan ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" icon="arrows-clockwise" onClick={() => actions.proposePlan(today)}>
            Nieuw voorstel
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon="eye-slash"
            onClick={() => {
              actions.dismissPlan(today);
              setEditing(false);
            }}
          >
            Dagplan verbergen
          </Button>
        </div>
      ) : null}

      {allDay.length ? (
        <div className="flex flex-wrap gap-2">
          {allDay.map((o) => (
            <button key={o.key} type="button" className="chip" onClick={() => onOpenOccurrence(o.key)}>
              <Icon name={o.icon ?? "calendar-star"} size={16} style={{ color: o.color }} />
              {o.title}
              <span className="count">hele dag</span>
            </button>
          ))}
        </div>
      ) : null}

      {rows.length === 0 ? (
        <p className="m-0 text-text2">Nog niets gepland vandaag.</p>
      ) : (
        <ol className="m-0 p-0 list-none relative">
          {rows.map((r, i) => (
            <TimelineItem key={r.key} row={r} showNow={i === nowIndex} nowLabel={hhmmOf(nowMs)} editing={editing} today={today} />
          ))}
          {nowIndex === -1 ? <NowMarker label={hhmmOf(nowMs)} /> : null}
        </ol>
      )}
    </section>
  );
}

function NowMarker({ label }: { label: string }) {
  return (
    <li className="flex items-center gap-3 py-1.5" aria-label={`Nu, ${label}`}>
      <span className="w-14 text-right text-xs font-semibold text-accent2 tnum">{label}</span>
      <span className="relative flex-none w-3 h-3 rounded-full" style={{ background: "var(--accent2)", boxShadow: "0 0 0 4px color-mix(in srgb, var(--accent2) 25%, transparent)" }} />
      <span className="flex-1 h-px" style={{ background: "color-mix(in srgb, var(--accent2) 50%, transparent)" }} />
      <span className="text-xs font-semibold text-accent2">Nu</span>
    </li>
  );
}

function TimelineItem({ row: r, showNow, nowLabel, editing, today }: { row: Row; showNow: boolean; nowLabel: string; editing: boolean; today: string }) {
  const tint = r.color ?? "var(--accent)";
  return (
    <>
      {showNow ? <NowMarker label={nowLabel} /> : null}
      <li className={cx("flex items-stretch gap-3", r.past && !r.current && "opacity-55")}>
        <span className="w-14 flex-none pt-3 text-right text-xs text-text2 tnum leading-tight whitespace-pre-line">{r.time.replace("–", "\n–")}</span>
        <span className="relative flex-none w-3 flex justify-center" aria-hidden="true">
          <span className="absolute top-0 bottom-0 w-px" style={{ background: "color-mix(in srgb, var(--accent) 28%, transparent)" }} />
          <span className="relative mt-4 w-2.5 h-2.5 rounded-full" style={{ background: r.kind === "moment" ? tint : "var(--surface2)", border: `2px solid ${tint}` }} />
        </span>
        <div
          className={cx("flex-1 min-w-0 flex items-center gap-3 my-1 px-3 py-2.5 rounded-2xl", r.kind === "moment" && "border")}
          style={
            r.kind === "moment"
              ? { background: `color-mix(in srgb, ${tint} 14%, transparent)`, borderColor: `color-mix(in srgb, ${tint} 35%, transparent)` }
              : r.current
                ? { background: "var(--surface)" }
                : undefined
          }
        >
          {r.check ? (
            <Check checked={r.check.checked} onToggle={r.check.toggle} label={r.check.label} />
          ) : (
            <Icon name={r.icon} size={20} style={{ color: r.kind === "moment" ? tint : undefined }} className={r.kind === "moment" ? undefined : "text-text2"} />
          )}
          <button type="button" className="flex-1 min-w-0 text-left bg-transparent border-0 p-0" onClick={r.open} disabled={!r.open}>
            <span className={cx("block truncate font-medium", r.done && "line-through text-text3")}>{r.title}</span>
            <span className="block truncate text-xs text-text2">{r.current ? `Nu · ${r.meta}` : r.meta}</span>
          </button>
          {editing && r.planItemId ? (
            <span className="flex items-center -mr-1.5">
              <IconButton icon="minus" label="15 minuten eerder" onClick={() => actions.shiftPlanItem(today, r.planItemId!, -15)} />
              <IconButton icon="plus" label="15 minuten later" onClick={() => actions.shiftPlanItem(today, r.planItemId!, 15)} />
              <IconButton icon="x" label="Uit dagplan halen" onClick={() => actions.removePlanItem(today, r.planItemId!)} />
            </span>
          ) : null}
        </div>
      </li>
    </>
  );
}
