"use client";
import { useEffect, useMemo, useState } from "react";
import { dateKey, formatShort, relativeDay } from "@/domain/dates";
import { doneOn, isLive, listCounts, listTasks, smartCounts, smartList, type TaskGroup } from "@/domain/tasks";
import type { SmartListId, Task } from "@/domain/types";
import { actions } from "@/store/actions";
import { useDb, useToday } from "@/store/hooks";
import { sortedLists } from "@/store/selectors";
import { Button, Chip, cx, Empty, Icon, IconButton } from "@/ui/kit";
import { Panel } from "@/ui/shell/Panel";
import { navigate } from "@/ui/shell/router";
import { ListSheet } from "@/ui/tasks/ListSheet";
import { QuickAdd } from "@/ui/tasks/QuickAdd";
import { TaskRow, type RowContext } from "@/ui/tasks/TaskRow";
import { TaskSheet } from "@/ui/tasks/TaskSheet";

const SMART: { id: SmartListId; label: string; icon: string }[] = [
  { id: "vandaag", label: "Vandaag", icon: "sun-horizon" },
  { id: "binnenkort", label: "Binnenkort", icon: "calendar-dots" },
  { id: "ooit", label: "Ooit", icon: "planet" },
];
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
  if (smart === "vandaag" && g.id === "today") return null;
  return null;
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

  const lists = useMemo(() => sortedLists(db), [db]);
  const ownList = !isSmart(sel) && isLive(db.lists[sel]) ? db.lists[sel] : null;
  const smart: SmartListId | null = isSmart(sel) ? sel : ownList ? null : "vandaag";
  const current = smart ?? ownList!.id;
  const shopping = ownList?.kind === "shopping";

  const choose = (id: string) => {
    setSel(id);
    if (!companion) navigate(`/taken/${id}`, { replace: true });
  };

  const sCounts = useMemo(() => smartCounts(db.tasks, today), [db.tasks, today]);
  const lCounts = useMemo(() => listCounts(db.tasks, db.lists), [db.tasks, db.lists]);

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
  const dismissHint = () => {
    setHint(false);
    try {
      localStorage.setItem(HINT_KEY, "1");
    } catch {
      /* ignore */
    }
  };

  const title = smart ? "Taken" : ownList!.name;
  return (
    <Panel
      companion={companion}
      title={title}
      sub={smart ? undefined : shopping ? "Boodschappenlijst" : "Eigen lijst"}
      actions={ownList ? <IconButton icon="pencil-simple" label="Lijst bewerken" onClick={() => setListSheet("edit")} /> : undefined}
    >
      <QuickAdd listId={ownList?.id ?? null} smart={smart} shopping={shopping} />

      <nav aria-label="Lijsten" className="-mx-4 px-4 overflow-x-auto scroll-quiet">
        <div className="flex gap-2 w-max pb-1">
          {SMART.map((s) => (
            <Chip key={s.id} icon={s.icon} active={current === s.id} count={sCounts[s.id]} onClick={() => choose(s.id)}>
              {s.label}
            </Chip>
          ))}
          <span className="w-px self-stretch bg-line mx-1" aria-hidden="true" />
          {lists.map((l) => (
            <Chip key={l.id} icon={l.icon} active={current === l.id} count={lCounts[l.id] ?? 0} onClick={() => choose(l.id)} style={l.color ? ({ "--ic1": l.color } as React.CSSProperties) : undefined}>
              {l.name}
            </Chip>
          ))}
          <Chip icon="plus" onClick={() => setListSheet("new")} aria-label="Nieuwe lijst">
            Lijst
          </Chip>
        </div>
      </nav>

      {openCount === 0 ? (
        smart ? (
          <Empty {...EMPTY[smart]} />
        ) : (
          <Empty icon={ownList!.icon} title="Nog leeg" text={shopping ? "Typ hierboven wat je nodig hebt." : "Voeg hierboven je eerste taak toe."} />
        )
      ) : (
        <div className="flex flex-col gap-4">
          {groups
            .filter((g) => g.tasks.length)
            .map((g) => {
              const head = groupTitle(g, smart, today);
              return (
                <div key={g.id} role={head ? "group" : undefined} aria-label={head?.text}>
                  {head ? <h3 className={cx("label mb-1", head.danger && "text-danger")}>{head.text}</h3> : null}
                  <div className="divide">
                    {g.tasks.map((t) => (
                      <TaskRow key={t.id} task={t} ctx={ctx} onOpen={setOpenTask} onSwiped={hint ? dismissHint : undefined} />
                    ))}
                  </div>
                </div>
              );
            })}
          {hint ? (
            <p className="m-0 flex items-center gap-2 text-sm text-text3">
              <Icon name="hand-swipe-right" size={18} />
              Veeg naar rechts om af te vinken
            </p>
          ) : null}
        </div>
      )}

      {done.length ? (
        <details className="group">
          <summary className="flex items-center gap-2 min-h-11 cursor-pointer list-none text-text2">
            <Icon name="check-circle" size={18} />
            <span className="font-medium">{smart === "vandaag" ? "Vandaag gedaan" : "Afgevinkt"}</span>
            <span className="tnum text-text3">{done.length}</span>
            <Icon name="caret-down" size={16} className="ml-auto transition-transform group-open:rotate-180" />
          </summary>
          <div className="divide mt-1">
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
