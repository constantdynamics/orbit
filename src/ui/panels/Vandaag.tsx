"use client";
import { useEffect, useMemo, useState } from "react";
import { formatLong, greeting, toMin } from "@/domain/dates";
import { DEFAULT_FREE_DAYS, freeDayLabel, freeDayOn } from "@/domain/freedays";
import { compareTasks, isOpen } from "@/domain/tasks";
import { actions } from "@/store/actions";
import { useNow, useSettings } from "@/store/hooks";
import { OccurrenceSheet } from "@/ui/agenda/OccurrenceSheet";
import { Button, IconButton, Sheet } from "@/ui/kit";
import { Panel } from "@/ui/shell/Panel";
import { routeHref } from "@/ui/shell/router";
import { useColumns } from "@/ui/shell/useColumns";
import { QuickAdd } from "@/ui/tasks/QuickAdd";
import { TaskRow, type RowContext } from "@/ui/tasks/TaskRow";
import { TaskSheet } from "@/ui/tasks/TaskSheet";
import { DayClock } from "@/ui/today/DayClock";
import { buildDayItems, nextItemKey } from "@/ui/today/dayItems";
import { DayTimeline } from "@/ui/today/DayTimeline";
import { useDayData } from "@/ui/today/useToday";
import { SituationChips, TuningSheet, useWatNu, WatNuCard } from "@/ui/today/WatNu";

const AUTO_PLAN_KEY = "orbit:v2:autoplan";

export function Vandaag({ companion }: { companion?: boolean }) {
  const now = useNow(1000);
  const nowMs = now.getTime();
  const minute = Math.floor(nowMs / 60_000);
  const settings = useSettings();
  const columns = useColumns();
  const { db, today, occ2, occToday, plan } = useDayData(nowMs);
  const w = useWatNu(nowMs);
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [openOcc, setOpenOcc] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  // Morning: propose a day plan automatically (once per day per device).
  useEffect(() => {
    if (!settings.morningPlan.enabled || plan) return;
    const nowMin = now.getHours() * 60 + now.getMinutes();
    if (nowMin < toMin(settings.wake) || nowMin > toMin(settings.sleep) - 120) return;
    const hasTasks = Object.values(db.tasks).some((t) => isOpen(t) && t.due && t.due <= today);
    if (!hasTasks) return;
    try {
      if (localStorage.getItem(AUTO_PLAN_KEY) === today) return;
      localStorage.setItem(AUTO_PLAN_KEY, today);
    } catch {
      /* ignore */
    }
    actions.proposePlan(today);
  }, [today, plan, settings.morningPlan.enabled, settings.wake, settings.sleep, db.tasks]); // eslint-disable-line react-hooks/exhaustive-deps

  // Everything on today's timeline and dial; recomputed per minute, not per second.
  const items = useMemo(
    () =>
      buildDayItems({
        nowMs: minute * 60_000,
        today,
        occ2,
        occToday,
        plan,
        tasks: db.tasks,
        lists: db.lists,
        settings: { wake: settings.wake, sleep: settings.sleep, winddown: settings.winddown },
      }),
    [minute, today, occ2, occToday, plan, db.tasks, db.lists, settings.wake, settings.sleep, settings.winddown],
  );
  const nextKey = nextItemKey(items, w.res.top);
  const nowMin = minute - Math.floor(new Date(nowMs).setHours(0, 0, 0, 0) / 60_000);

  // Untimed tasks for today that aren't in the day plan.
  const loose = useMemo(() => {
    const planned = new Set(plan && plan.status !== "dismissed" ? plan.items.map((i) => i.taskId).filter(Boolean) : []);
    return Object.values(db.tasks)
      .filter((t) => isOpen(t) && t.due && t.due <= today && !t.dueTime && !planned.has(t.id))
      .sort(compareTasks);
  }, [db.tasks, plan, today]);

  const ctx: RowContext = { today, showList: true, showDue: false, lists: db.lists };
  const date = formatLong(today);
  const freeDays = db.meta.settings.freeDays;
  const freeDay = useMemo(() => freeDayOn(today, freeDays ?? DEFAULT_FREE_DAYS), [today, freeDays]);
  const compact = columns > 1;
  return (
    <Panel
      companion={companion}
      className="panel-ground today-panel"
      eyebrow={
        <>
          {date[0].toUpperCase() + date.slice(1)}
          {freeDay ? " " : null}
          {freeDay ? <span className="today-free">{freeDayLabel(freeDay)}</span> : null}
        </>
      }
      title={greeting(now)}
      actions={<IconButton icon="plus" label="Snel toevoegen" tonal size={22} className="today-add" aria-haspopup="dialog" onClick={() => setAdding(true)} />}
    >
      <SituationChips w={w} />
      <DayClock items={items} nowMin={nowMin} nextKey={nextKey} sleep={settings.sleep} wake={settings.wake} free={w.situation} size={compact ? "laptop" : "phone"} />
      <WatNuCard w={w} nowMs={nowMs} />
      <DayTimeline
        items={items}
        nowMs={nowMs}
        today={today}
        occToday={occToday}
        plan={plan}
        nextKey={nextKey}
        nowMeta={w.situation}
        compact={compact}
        onOpenTask={setOpenTask}
        onOpenOccurrence={setOpenOcc}
      />
      {loose.length ? (
        <section aria-labelledby="ook-vandaag" className="today-more">
          <div className="jd-head">
            <h2 id="ook-vandaag" className="jd-heading">
              Ook vandaag
            </h2>
            <a href={routeHref("/taken/vandaag")} className="today-link">
              Alle taken
            </a>
          </div>
          <div className="divide">
            {loose.slice(0, 6).map((t) => (
              <TaskRow key={t.id} task={t} ctx={ctx} onOpen={setOpenTask} />
            ))}
          </div>
          {loose.length > 6 ? (
            <Button variant="ghost" size="sm" onClick={() => (window.location.hash = "#/taken/vandaag")}>
              Nog {loose.length - 6} meer
            </Button>
          ) : null}
        </section>
      ) : null}
      <TuningSheet w={w} />
      <Sheet open={adding} onClose={() => setAdding(false)} title="Snel toevoegen" starry>
        <QuickAdd smart="vandaag" />
        <p className="today-add-hint">Zonder datum komt het op vandaag. Met ‘vandaag 18:30-19:30 hardlopen’ maak je een afspraak.</p>
      </Sheet>
      <TaskSheet taskId={openTask} onClose={() => setOpenTask(null)} />
      <OccurrenceSheet occKey={openOcc} onClose={() => setOpenOcc(null)} />
    </Panel>
  );
}
