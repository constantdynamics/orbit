"use client";
import { useEffect, useMemo, useState } from "react";
import { formatLong, greeting, toMin } from "@/domain/dates";
import { compareTasks, isOpen } from "@/domain/tasks";
import { actions } from "@/store/actions";
import { useNow, useSettings } from "@/store/hooks";
import { OccurrenceSheet } from "@/ui/agenda/OccurrenceSheet";
import { Button } from "@/ui/kit";
import { Panel } from "@/ui/shell/Panel";
import { routeHref } from "@/ui/shell/router";
import { TaskRow, type RowContext } from "@/ui/tasks/TaskRow";
import { TaskSheet } from "@/ui/tasks/TaskSheet";
import { DayTimeline } from "@/ui/today/DayTimeline";
import { useDayData } from "@/ui/today/useToday";
import { WatNu } from "@/ui/today/WatNu";

const AUTO_PLAN_KEY = "orbit:v2:autoplan";

export function Vandaag({ companion }: { companion?: boolean }) {
  const now = useNow(1000);
  const nowMs = now.getTime();
  const settings = useSettings();
  const { db, today, occ2, occToday, plan } = useDayData(nowMs);
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [openOcc, setOpenOcc] = useState<string | null>(null);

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

  // Untimed tasks for today that aren't in the day plan.
  const loose = useMemo(() => {
    const planned = new Set(plan && plan.status !== "dismissed" ? plan.items.map((i) => i.taskId).filter(Boolean) : []);
    return Object.values(db.tasks)
      .filter((t) => isOpen(t) && t.due && t.due <= today && !t.dueTime && !planned.has(t.id))
      .sort(compareTasks);
  }, [db.tasks, plan, today]);

  const ctx: RowContext = { today, showList: true, showDue: false, lists: db.lists };
  const date = formatLong(today);
  return (
    <Panel companion={companion} title={greeting(now)} sub={date[0].toUpperCase() + date.slice(1)}>
      <WatNu nowMs={nowMs} />
      <DayTimeline nowMs={nowMs} today={today} occ2={occ2} occToday={occToday} plan={plan} onOpenTask={setOpenTask} onOpenOccurrence={setOpenOcc} />
      {loose.length ? (
        <section aria-labelledby="ook-vandaag">
          <div className="flex items-center min-h-11">
            <h2 id="ook-vandaag" className="label">
              Ook vandaag
            </h2>
            <a href={routeHref("/taken/vandaag")} className="ml-auto text-sm text-text2 no-underline min-h-11 inline-flex items-center">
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
      <TaskSheet taskId={openTask} onClose={() => setOpenTask(null)} />
      <OccurrenceSheet occKey={openOcc} onClose={() => setOpenOcc(null)} />
    </Panel>
  );
}
