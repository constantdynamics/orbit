"use client";
import { useRef } from "react";
import { at, durationLabel, overdueLabel, relativeDay } from "@/domain/dates";
import type { Task, TaskList } from "@/domain/types";
import { native } from "@/native/bridge";
import { actions } from "@/store/actions";
import { Check, cx, Icon, Planet } from "@/ui/kit";
import { Countdown } from "@/ui/today/Countdown";

/** Swipe distance (px) that completes a task (DECISIONS 15). */
const SWIPE_DONE = 96;
/** Priority flag colour (SPEC §5.11, the Afspraak orange; palette-independent). */
export const FLAG_COLOR = "#FFB648";

export type RowContext = { today: string; showList: boolean; showDue: boolean; lists: Record<string, TaskList> };

type Meta = { key: string; icon?: string; dot?: string; text: string; tone?: "danger" };

function meta(t: Task, ctx: RowContext): Meta[] {
  const out: Meta[] = [];
  const list = t.listId ? ctx.lists[t.listId] : null;
  if (ctx.showList && list && !list.deletedAt) out.push({ key: "list", dot: list.color ?? "var(--accent)", text: list.name });
  if (!t.doneAt && t.due && t.due < ctx.today) out.push({ key: "due", icon: "warning-circle", text: overdueLabel(t.due, ctx.today) ?? "te laat", tone: "danger" });
  else if (ctx.showDue && t.due) out.push({ key: "due", icon: "calendar-dots", text: relativeDay(t.due, ctx.today) });
  if (t.dueTime) out.push({ key: "time", icon: "clock", text: t.dueTime });
  if (t.estimateMin) out.push({ key: "est", icon: "hourglass-medium", text: durationLabel(t.estimateMin) });
  if (t.recurrence) out.push({ key: "rec", icon: "repeat", text: "Herhaalt" });
  if (t.checklist.length) out.push({ key: "check", icon: "list-checks", text: `${t.checklist.filter((c) => c.done).length}/${t.checklist.length}` });
  return out;
}

/**
 * A task row (SPEC §5.11): a 22px-radius card with a round check, the title and a meta line.
 * Tap opens it, the circle completes it, swiping right (96 px) completes it too; while
 * swiping, the accent layer with "Klaar" shows underneath. The row itself stays opaque.
 */
export function TaskRow({ task, ctx, onOpen, onSwiped }: { task: Task; ctx: RowContext; onOpen: (id: string) => void; onSwiped?: () => void }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const bgRef = useRef<HTMLDivElement>(null);
  const g = useRef({ x0: 0, y0: 0, dx: 0, active: false, decided: false, horizontal: false, swiped: false });
  const done = !!task.doneAt;
  const parts = meta(task, ctx);
  const flag = task.priority === 1 && !done;
  // "Begint over 25 min": open tasks with a time today.
  const startMs = !done && task.due === ctx.today && task.dueTime ? at(task.due, task.dueTime) : null;

  const setX = (x: number, animate: boolean) => {
    const el = rowRef.current;
    const bg = bgRef.current;
    if (!el || !bg) return;
    el.style.transition = animate ? "transform .22s cubic-bezier(.2,.8,.2,1), box-shadow .22s" : "none";
    el.style.transform = x ? `translateX(${x}px)` : "";
    el.style.boxShadow = x ? "-8px 0 18px var(--shadow)" : "";
    bg.style.opacity = String(Math.min(1, x / SWIPE_DONE));
    bg.dataset.ready = String(x >= SWIPE_DONE);
  };

  const complete = () => {
    native.haptic(done ? "tick" : "success");
    actions.toggleTask(task.id);
  };

  return (
    <div className="task-row" data-done={done || undefined}>
      <div ref={bgRef} aria-hidden="true" className="task-swipe" style={{ opacity: 0 }}>
        <span className="task-swipe-action">
          <Icon name={done ? "arrow-counter-clockwise" : "check"} size={20} />
          {done ? "Terugzetten" : "Klaar"}
        </span>
      </div>
      <div
        ref={rowRef}
        className="task-row-body"
        style={{ touchAction: "pan-y" }}
        onPointerDown={(e) => {
          if (e.pointerType === "mouse" && e.button !== 0) return;
          g.current = { x0: e.clientX, y0: e.clientY, dx: 0, active: true, decided: false, horizontal: false, swiped: false };
        }}
        onPointerMove={(e) => {
          const s = g.current;
          if (!s.active) return;
          const dx = e.clientX - s.x0;
          const dy = e.clientY - s.y0;
          if (!s.decided) {
            if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
            s.decided = true;
            s.horizontal = dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.4;
            if (s.horizontal) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          }
          if (!s.horizontal) return;
          s.dx = Math.max(0, dx);
          setX(Math.min(s.dx, 150), false);
        }}
        onPointerUp={() => {
          const s = g.current;
          if (s.horizontal) {
            s.swiped = true;
            setX(0, true);
            if (s.dx >= SWIPE_DONE) {
              complete();
              onSwiped?.();
            }
          }
          s.active = false;
        }}
        onPointerCancel={() => {
          g.current.active = false;
          setX(0, true);
        }}
      >
        <Check checked={done} onToggle={complete} label={done ? `${task.title}: terugzetten` : `${task.title}: afvinken`} />
        <button
          type="button"
          className="task-open text-left"
          onClick={(e) => {
            if (g.current.swiped) {
              g.current.swiped = false;
              e.preventDefault();
              return;
            }
            onOpen(task.id);
          }}
        >
          <span className="task-title">{task.title}</span>
          {parts.length ? (
            <span className="task-meta">
              {parts.map((p) => (
                <span key={p.key} className={cx("task-meta-item", p.tone === "danger" && "text-danger")}>
                  {p.dot ? <Planet color={p.dot} size={8} /> : p.icon ? <Icon name={p.icon} size={14} /> : null}
                  {p.text}
                </span>
              ))}
              {startMs !== null ? <Countdown startMs={startMs} /> : null}
            </span>
          ) : null}
        </button>
        {flag ? <Icon name="flag" size={18} color={FLAG_COLOR} label="Hoge prioriteit" className="task-flag" /> : null}
      </div>
    </div>
  );
}
