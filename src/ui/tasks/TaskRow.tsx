"use client";
import { useRef } from "react";
import { durationLabel, overdueLabel, relativeDay } from "@/domain/dates";
import type { Task, TaskList } from "@/domain/types";
import { native } from "@/native/bridge";
import { actions } from "@/store/actions";
import { Check, cx, Icon } from "@/ui/kit";

const SWIPE_DONE = 96;

export type RowContext = { today: string; showList: boolean; showDue: boolean; lists: Record<string, TaskList> };

function meta(t: Task, ctx: RowContext): { icon?: string; text: string; tone?: "danger" | "accent" }[] {
  const out: { icon?: string; text: string; tone?: "danger" | "accent" }[] = [];
  const list = t.listId ? ctx.lists[t.listId] : null;
  if (ctx.showList && list && !list.deletedAt) out.push({ icon: list.icon, text: list.name });
  if (!t.doneAt && t.due && t.due < ctx.today) out.push({ icon: "warning-circle", text: overdueLabel(t.due, ctx.today) ?? "te laat", tone: "danger" });
  else if (ctx.showDue && t.due) out.push({ icon: "calendar-dots", text: relativeDay(t.due, ctx.today) });
  if (t.dueTime) out.push({ icon: "clock", text: t.dueTime });
  if (t.estimateMin) out.push({ icon: "hourglass-medium", text: durationLabel(t.estimateMin) });
  if (t.priority === 1) out.push({ icon: "flag", text: "Hoog", tone: "accent" });
  if (t.recurrence) out.push({ icon: "repeat", text: "Herhaalt" });
  if (t.checklist.length) out.push({ icon: "list-checks", text: `${t.checklist.filter((c) => c.done).length}/${t.checklist.length}` });
  return out;
}

/** A task row: tap opens it, the circle completes it, swiping right completes it too. */
export function TaskRow({ task, ctx, onOpen, onSwiped }: { task: Task; ctx: RowContext; onOpen: (id: string) => void; onSwiped?: () => void }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const bgRef = useRef<HTMLDivElement>(null);
  const g = useRef({ x0: 0, y0: 0, dx: 0, active: false, decided: false, horizontal: false, swiped: false });
  const done = !!task.doneAt;
  const parts = meta(task, ctx);

  const setX = (x: number, animate: boolean) => {
    const el = rowRef.current;
    const bg = bgRef.current;
    if (!el || !bg) return;
    el.style.transition = animate ? "transform .22s cubic-bezier(.2,.8,.2,1)" : "none";
    el.style.transform = x ? `translateX(${x}px)` : "";
    bg.style.opacity = String(Math.min(1, x / SWIPE_DONE));
  };

  const complete = () => {
    native.haptic(done ? "tick" : "success");
    actions.toggleTask(task.id);
  };

  return (
    <div className="relative overflow-hidden" style={{ borderRadius: 14 }}>
      <div ref={bgRef} aria-hidden="true" className="absolute inset-0 flex items-center gap-2 pl-4 font-semibold" style={{ opacity: 0, background: "var(--accent)", color: "var(--on-accent)" }}>
        <Icon name="check" size={20} color="currentColor" fill={0} />
        {done ? "Terugzetten" : "Klaar"}
      </div>
      <div
        ref={rowRef}
        className="relative flex items-start gap-3 py-3 pr-1 bg-bg"
        style={{ touchAction: "pan-y", background: "var(--row-bg, var(--bg))" }}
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
          setX(Math.min(s.dx, 150) , false);
        }}
        onPointerUp={() => {
          const s = g.current;
          if (s.horizontal) {
            s.swiped = true;
            if (s.dx >= SWIPE_DONE) {
              setX(0, true);
              complete();
              onSwiped?.();
            } else setX(0, true);
          }
          s.active = false;
        }}
        onPointerCancel={() => {
          g.current.active = false;
          setX(0, true);
        }}
      >
        <div className="pt-0.5">
          <Check checked={done} onToggle={complete} label={done ? `${task.title}: terugzetten` : `${task.title}: afvinken`} />
        </div>
        <button
          type="button"
          className="flex-1 min-w-0 text-left bg-transparent border-0 p-0"
          onClick={(e) => {
            if (g.current.swiped) {
              g.current.swiped = false;
              e.preventDefault();
              return;
            }
            onOpen(task.id);
          }}
        >
          <span className={cx("block leading-snug", done && "line-through text-text3")}>{task.title}</span>
          {parts.length ? (
            <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[0.8rem] text-text2">
              {parts.map((p) => (
                <span key={p.text + (p.icon ?? "")} className={cx("inline-flex items-center gap-1", p.tone === "danger" && "text-danger", p.tone === "accent" && "text-accent")}>
                  {p.icon ? <Icon name={p.icon} size={14} /> : null}
                  {p.text}
                </span>
              ))}
            </span>
          ) : null}
        </button>
      </div>
    </div>
  );
}
