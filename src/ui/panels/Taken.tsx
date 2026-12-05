"use client";
import { useEffect, useMemo, useState } from "react";
import { dateKey, formatShort, relativeDay } from "@/domain/dates";
import { doneOn, isLive, listTasks, smartList, type TaskGroup } from "@/domain/tasks";
import type { SmartListId, Task } from "@/domain/types";
import { actions } from "@/store/actions";
import { useDb, useToday } from "@/store/hooks";
import { Button, Chip, cx, Empty, Icon, IconButton, Planet } from "@/ui/kit";
import { Panel } from "@/ui/shell/Panel";
import { navigate } from "@/ui/shell/router";
import { listStats, planetSummary, type PlanetStat } from "@/ui/tasks/listStats";
import { ListSheet } from "@/ui/tasks/ListSheet";
import { QuickAdd } from "@/ui/tasks/QuickAdd";
import { TaskRow, type RowContext } from "@/ui/tasks/TaskRow";
import { TaskSheet } from "@/ui/tasks/TaskSheet";

const isSmart = (id: string): id is SmartListId => id === "vandaag" || id === "binnenkort" || id === "ooit";
const HINT_KEY = "orbit:v2:hint-swipe";

const EMPTY: Record<SmartListId, { icon: string; title: string; text: string }> = {
  vandaag: { icon: "sun-horizon", title: "Niets meer voor vandaag", text: "Geniet ervan — of haal iets naar voren uit Binnenkort." },
  binnenkort: { icon: "calendar-dots", title: "Niets gepland", text: "Taken met een datum na vandaag verschijnen hier." },
  ooit: { icon: "planet", title: "Geen ideeën voor later", text: "Taken zonder datum komen hier terecht." },
};

function groupTitle(g: TaskGroup, smart: SmartListId | null, today: string): { text: string; danger?: boolean } | null {
  if (!smart) return null;
  if (g.id === "late") return { text: "Te laat", danger: true };
  if (smart === "binnenkort") {
    const rel = relativeDay(g.label, today);
    const short = formatShort(g.label);
    return { text: rel === short ? short : `${rel[0].toUpperCase()}${rel.slice(1)} · ${short}` };
  }
  return null;
}

/** One list as a planet chip (SPEC §6b): dot (ringed for smart lists), name, open count, done today. */
function PlanetChip({ p, active, onClick }: { p: PlanetStat; active: boolean; onClick: () => void }) {
  return (
    // Name = visible text (list name + open count); the counts in words are the description.
    <Chip active={active} onClick={onClick} title={planetSummary(p)} className="planet-chip">
      <Planet color={p.color} ring={p.ring} size={p.ring ? 12 : 14} />
      <span className="planet-name">{p.name}</span>
      <span className="count">{p.open}</span>
      {p.done ? (
        <span className="planet-done" aria-hidden="true">
          <Icon name="check" size={14} />
          {p.done}
        </span>
      ) : null}
    </Chip>
  );
}

export function Taken({ companion, list }: { companion?: boolean; list: string | null }) {
  const db = useDb();
  const today = useToday();
  const [sel, setSel] = useState<string>(list ?? "vandaag");
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [listSheet, setListSheet] = useState<"new" | "edit" | null>(null);
  const [hint, setHint] = useState(false);

  useEffect(() => {
    if (list) setSel(list);
  }, [list]);
  useEffect(() => {
    try {
      setHint(!localStorage.getItem(HINT_KEY));
    } catch {
      /* ignore */
    }
  }, []);

  const ownList = !isSmart(sel) && isLive(db.lists[sel]) ? db.lists[sel] : null;
  const smart: SmartListId | null = isSmart(sel) ? sel : ownList ? null : "vandaag";
  const current = smart ?? ownList!.id;
  const shopping = ownList?.kind === "shopping";

  const choose = (id: string) => {
    setSel(id);
    if (!companion) navigate(`/taken/${id}`, { replace: true });
  };

  const planets = useMemo(() => listStats(db.tasks, db.lists, today, (iso) => dateKey(new Date(iso))), [db.tasks, db.lists, today]);

  const groups: TaskGroup[] = useMemo(() => {
    if (smart) return smartList(db.tasks, smart, today);
    return [{ id: "open", label: "", tasks: listTasks(db.tasks, ownList!.id) }];
  }, [db.tasks, smart, ownList, today]);

  const done: Task[] = useMemo(() => {
    if (smart === "vandaag") return doneOn(db.tasks, today, (iso) => dateKey(new Date(iso)));
    if (ownList)
      return Object.values(db.tasks)
        .filter((t) => !t.deletedAt && t.doneAt && t.listId === ownList.id)
        .sort((a, b) => (b.doneAt! > a.doneAt! ? 1 : -1))
        .slice(0, 30);
    return [];
  }, [db.tasks, smart, ownList, today]);

  const ctx: RowContext = { today, showList: !!smart, showDue: !smart || smart === "ooit", lists: db.lists };
  const openCount = groups.reduce((n, g) => n + g.tasks.length, 0);
  const doneToday = planets.smart[0].done;
  const dismissHint = () => {
    setHint(false);
    try {
      localStorage.setItem(HINT_KEY, "1");
    } catch {
      /* ignore */
    }
  };

  const empty = (() => {
    if (ownList)
      return {
        icon: ownList.icon,
        title: "Nog leeg",
        text: shopping ? "Typ hierboven wat je nodig hebt, bijv. ‘melk, eieren en brood’." : "Voeg hierboven je eerste taak toe.",
      };
    if (smart === "vandaag" && doneToday)
      return { icon: "check-circle", title: "Alles gedaan voor vandaag", text: `${doneToday === 1 ? "1 taak" : `${doneToday} taken`} afgevinkt. Geniet ervan — of haal iets naar voren uit Binnenkort.` };
    return EMPTY[smart!];
  })();

  const title = smart ? "Taken" : ownList!.name;
  return (
    <Panel
      companion={companion}
      title={title}
      sub={smart ? undefined : shopping ? "Boodschappenlijst" : "Eigen lijst"}
      actions={ownList ? <IconButton icon="pencil-simple" label="Lijst bewerken" onClick={() => setListSheet("edit")} /> : undefined}
    >
      <div className="taken">
        <QuickAdd listId={ownList?.id ?? null} smart={smart} shopping={shopping} />

        <nav aria-label="Lijsten" className="planets">
          <div role="group" aria-label="Slimme lijsten" className="planet-row">
            {planets.smart.map((p) => (
              <PlanetChip key={p.id} p={p} active={current === p.id} onClick={() => choose(p.id)} />
            ))}
          </div>
          <div role="group" aria-label="Eigen lijsten" className="planet-row">
            {planets.own.map((p) => (
              <PlanetChip key={p.id} p={p} active={current === p.id} onClick={() => choose(p.id)} />
            ))}
            <Chip icon="plus" onClick={() => setListSheet("new")} aria-label="Nieuwe lijst" className="planet-new">
              Lijst
            </Chip>
          </div>
        </nav>

        {openCount === 0 ? (
          <Empty icon={empty.icon} title={empty.title} text={empty.text} />
        ) : (
          <div className="flex flex-col gap-4">
            {groups
              .filter((g) => g.tasks.length)
              .map((g, _i, shown) => {
                // Below "Te laat", today's own tasks get a heading too.
                const head = groupTitle(g, smart, today) ?? (g.id === "today" && shown.length > 1 ? { text: "Vandaag" } : null);
                return (
                  <div key={g.id} role={head ? "group" : undefined} aria-label={head?.text}>
                    {head ? (
                      // h3 keeps the test selector (h3.label); aria-level follows the panel title (h1, or h2 in a companion).
                      <h3 aria-level={companion ? 3 : 2} className={cx("label task-group-label", head.danger && "text-danger")}>
                        {head.text}
                      </h3>
                    ) : null}
                    <div className="divide task-list">
                      {g.tasks.map((t) => (
                        <TaskRow key={t.id} task={t} ctx={ctx} onOpen={setOpenTask} onSwiped={hint ? dismissHint : undefined} />
                      ))}
                    </div>
                  </div>
                );
              })}
            {hint ? (
              <p className="swipe-hint">
                <Icon name="hand-swipe-right" size={18} />
                Veeg naar rechts om af te vinken
              </p>
            ) : null}
          </div>
        )}

        {done.length ? (
          <details className="group task-done">
            <summary>
              <Icon name="check-circle" size={20} className="text-accent" />
              <span className="font-medium text-text">{smart === "vandaag" ? "Vandaag gedaan" : "Afgevinkt"}</span>
              <span className="tnum text-text2">{done.length}</span>
              <Icon name="caret-down" size={16} className="ml-auto transition-transform group-open:rotate-180" />
            </summary>
            <div className="divide task-list">
              {done.map((t) => (
                <TaskRow key={t.id} task={t} ctx={ctx} onOpen={setOpenTask} />
              ))}
            </div>
            {ownList ? (
              <Button variant="ghost" size="sm" icon="broom" className="mt-2" onClick={() => actions.clearDone(ownList.id)}>
                Afgevinkte opruimen
              </Button>
            ) : null}
          </details>
        ) : null}
      </div>

      <TaskSheet taskId={openTask} onClose={() => setOpenTask(null)} />
      <ListSheet
        open={listSheet !== null}
        list={listSheet === "edit" ? ownList : null}
        onClose={() => setListSheet(null)}
        onCreated={(id) => choose(id)}
      />
    </Panel>
  );
}
