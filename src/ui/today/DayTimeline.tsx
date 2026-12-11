"use client";
// "Je dag" (SPEC-PLANETARIUM §5.19): today's blocks, plan items, prep steps and tasks on a
// dotted spine of 36px nodes, with a "Nu" row. Rows stay interactive (checkbox, open the
// task or the agenda block); the model comes from dayItems.ts.
import { useState, type CSSProperties } from "react";
import { atMin, hhmmOf } from "@/domain/dates";
import { isOpen } from "@/domain/tasks";
import type { DayPlan, Occurrence } from "@/domain/types";
import { native } from "@/native/bridge";
import { actions } from "@/store/actions";
import { useDb } from "@/store/hooks";
import { Button, Check, cx, Icon, IconButton, Planet } from "@/ui/kit";
import { Countdown } from "./Countdown";
import { type DayItem, minOfDay } from "./dayItems";

export function DayTimeline({
  items,
  nowMs,
  today,
  occToday,
  plan,
  nextKey,
  nowMeta,
  compact,
  onOpenTask,
  onOpenOccurrence,
}: {
  items: DayItem[];
  nowMs: number;
  today: string;
  occToday: Occurrence[];
  plan: DayPlan | null;
  /** Timeline item the "Wat nu?" suggestion points at (gets the accent ring). */
  nextKey: string | null;
  /** Line under "Nu" (the free time). */
  nowMeta: string | null;
  /** Laptop / companion column: smaller type, no meta line. */
  compact?: boolean;
  onOpenTask: (id: string) => void;
  onOpenOccurrence: (key: string) => void;
}) {
  const db = useDb();
  const [editing, setEditing] = useState(false);
  const nowMin = minOfDay(nowMs);
  const livePlan = plan && plan.status !== "dismissed" ? plan : null;
  const allDay = occToday.filter((o) => o.allDay);
  const nowIndex = items.findIndex((r) => r.startMin > nowMin);
  const hasTasksToPlan = Object.values(db.tasks).some((t) => isOpen(t) && t.due && t.due <= today);
  const nowLabel = hhmmOf(nowMs);
  const accepted = livePlan?.status === "accepted";

  const open = (r: DayItem): (() => void) | undefined => {
    if (r.kind === "moment" && r.ref.occKey) {
      const k = r.ref.occKey;
      return () => onOpenOccurrence(k);
    }
    const t = r.ref.taskId ? db.tasks[r.ref.taskId] : undefined;
    if ((r.kind === "task" || r.kind === "plan") && t && !t.deletedAt) return () => onOpenTask(t.id);
    return undefined;
  };
  const toggle = (r: DayItem): (() => void) | undefined => {
    if (!r.checkLabel) return undefined;
    if (r.kind === "prep" && r.ref.occKey && r.ref.stepId) {
      const k = r.ref.occKey;
      const s = r.ref.stepId;
      return () => actions.togglePrep(k, s);
    }
    if (r.ref.taskId) {
      const id = r.ref.taskId;
      return () => actions.toggleTask(id);
    }
    return undefined;
  };

  return (
    <section aria-labelledby="je-dag" className={cx("today-day", compact && "is-compact")}>
      <div className="jd-head">
        <h2 id="je-dag" className="jd-heading">
          Je dag
        </h2>
        {livePlan ? (
          <span className={cx("jd-status", accepted && "is-accepted")}>
            {accepted ? <Icon name="check-circle" size={16} className="text-accent" /> : <Planet color="var(--accent2)" size={8} />}
            {accepted ? "Goedgekeurd" : "Voorstel"}
          </span>
        ) : null}
      </div>

      {livePlan || hasTasksToPlan ? (
        <div className="jd-actions">
          {livePlan?.status === "draft" ? (
            <Button
              variant="primary"
              icon="check"
              className="flex-1"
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
            <Button
              variant={editing ? "tonal" : "secondary"}
              icon="pencil-simple"
              aria-pressed={editing}
              className={livePlan.status === "draft" ? "flex-1" : undefined}
              onClick={() => setEditing((e) => !e)}
            >
              {editing ? "Klaar" : "Aanpassen"}
            </Button>
          ) : (
            <Button variant="secondary" icon="sparkle" onClick={() => actions.proposePlan(today)}>
              Plan mijn dag
            </Button>
          )}
        </div>
      ) : null}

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
              {o.icon ? <Icon name={o.icon} size={16} style={{ color: o.color }} /> : <Planet color={o.color} size={10} />}
              {o.title}
              <span className="count">hele dag</span>
            </button>
          ))}
        </div>
      ) : null}

      {items.length === 0 ? (
        <p className="m-0 text-text2">Nog niets gepland vandaag.</p>
      ) : (
        <ol className="jd-list">
          {items.map((r, i) => (
            <TimelineItem
              key={r.key}
              row={r}
              showNow={i === nowIndex}
              nowLabel={nowLabel}
              nowMeta={nowMeta}
              next={r.key === nextKey}
              editing={editing}
              today={today}
              open={open(r)}
              toggle={toggle(r)}
            />
          ))}
          {nowIndex === -1 ? <NowRow label={nowLabel} meta={nowMeta} /> : null}
        </ol>
      )}
    </section>
  );
}

function NowRow({ label, meta }: { label: string; meta: string | null }) {
  return (
    <li className="jd-row jd-now" aria-label={`Nu, ${label}`}>
      <span className="jd-node" aria-hidden="true">
        <span className="jd-now-dot" />
      </span>
      <div className="jd-main">
        <span className="jd-time tnum">{label}</span>
        <span className="jd-title">Nu</span>
        {meta ? (
          <span className="jd-meta">
            <Planet color="var(--accent2)" size={8} />
            {meta}
          </span>
        ) : null}
      </div>
    </li>
  );
}

function TimelineItem({
  row: r,
  showNow,
  nowLabel,
  nowMeta,
  next,
  editing,
  today,
  open,
  toggle,
}: {
  row: DayItem;
  showNow: boolean;
  nowLabel: string;
  nowMeta: string | null;
  next: boolean;
  editing: boolean;
  today: string;
  open?: () => void;
  toggle?: () => void;
}) {
  const tint = r.kind === "break" ? "var(--text2)" : (r.color ?? "var(--accent)");
  // "Begint over 25 min" for upcoming appointments and timed tasks (not for the fixed week or plan suggestions).
  const countdownFor = !r.done && !r.past && !r.current && ((r.kind === "moment" && !r.routine) || r.kind === "task");
  const body = (
    <>
      <span className="jd-time tnum">{r.time}</span>
      <span className={cx("jd-title", r.done && "is-done")}>{r.title}</span>
      <span className="jd-meta">
        <Planet color={tint} size={8} />
        {r.current ? `Nu · ${r.meta}` : r.meta}
      </span>
      {countdownFor ? <Countdown startMs={atMin(today, r.startMin)} className="jd-countdown" /> : null}
    </>
  );
  return (
    <>
      {showNow ? <NowRow label={nowLabel} meta={nowMeta} /> : null}
      <li
        className="jd-row"
        data-kind={r.kind}
        data-nested={r.nested || undefined}
        data-past={(r.past && !r.current) || undefined}
        data-current={r.current || undefined}
        data-next={next || undefined}
        style={{ ["--tint" as string]: tint } as CSSProperties}
      >
        <span className="jd-node" aria-hidden="true">
          {r.icon ? <Icon name={r.icon} size={18} /> : <Planet color={tint} size={10} />}
        </span>
        {open ? (
          <button type="button" className="jd-main text-left" onClick={open}>
            {body}
          </button>
        ) : (
          <div className="jd-main">{body}</div>
        )}
        {toggle && r.checkLabel ? <Check checked={r.done} onToggle={toggle} label={r.checkLabel} size={24} /> : null}
        {editing && r.ref.planItemId ? (
          <span className="jd-edit">
            <IconButton icon="minus" label="15 minuten eerder" onClick={() => actions.shiftPlanItem(today, r.ref.planItemId!, -15)} />
            <IconButton icon="plus" label="15 minuten later" onClick={() => actions.shiftPlanItem(today, r.ref.planItemId!, 15)} />
            <IconButton icon="x" label="Uit dagplan halen" onClick={() => actions.removePlanItem(today, r.ref.planItemId!)} />
          </span>
        ) : null}
      </li>
    </>
  );
}
