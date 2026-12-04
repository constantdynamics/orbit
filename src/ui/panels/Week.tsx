"use client";
import { useEffect, useMemo, useState } from "react";
import { addDays, daysBetween, formatDayMonth, fromMin, isoWeek, startOfWeek } from "@/domain/dates";
import type { DateKey, Weekday } from "@/domain/types";
import { useDb, useNow, useToday } from "@/store/hooks";
import { occurrencesRange } from "@/store/selectors";
import { MomentEditor, type MomentDraftSeed } from "@/ui/agenda/MomentEditor";
import { OccurrenceSheet } from "@/ui/agenda/OccurrenceSheet";
import { weekBlocks, WeekGrid } from "@/ui/agenda/WeekGrid";
import { Button, Icon, IconButton, Segmented, Tag } from "@/ui/kit";
import { Panel } from "@/ui/shell/Panel";

const SPAN_KEY = "orbit:v2:week-span";

export function Week({ compact }: { compact?: boolean }) {
  const db = useDb();
  const today = useToday();
  const nowMs = useNow(60_000).getTime();
  const [weekStart, setWeekStart] = useState<DateKey>(() => startOfWeek(today));
  const [span, setSpan] = useState<"5" | "7">("7");
  const [openOcc, setOpenOcc] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ seed?: MomentDraftSeed } | null>(null);

  useEffect(() => {
    try {
      const v = localStorage.getItem(SPAN_KEY);
      if (v === "5" || v === "7") setSpan(v);
    } catch {
      /* ignore */
    }
  }, []);
  // A new day: keep showing the current week.
  useEffect(() => setWeekStart(startOfWeek(today)), [today]);

  const days = useMemo(() => daysBetween(weekStart, addDays(weekStart, compact || span === "7" ? 6 : 4)), [weekStart, span, compact]);
  const occ = useMemo(() => occurrencesRange(db, weekStart, addDays(weekStart, 6)), [db, weekStart]);
  const { blocks, allDay } = useMemo(() => weekBlocks(db, days, occ), [db, days, occ]);

  const summary = useMemo(() => {
    const per = new Map<string, { name: string; color: string; min: number; n: number }>();
    let once = 0;
    for (const o of occ) {
      if (o.allDay) continue;
      if (o.kind === "once") once++;
      const cat = o.categoryId ? db.categories[o.categoryId] : null;
      if (!cat || cat.deletedAt) continue;
      const cur = per.get(cat.id) ?? { name: cat.name, color: cat.color, min: 0, n: 0 };
      cur.min += Math.round((o.endMs - o.startMs) / 60_000);
      cur.n++;
      per.set(cat.id, cur);
    }
    const chips = [...per.values()]
      .sort((a, b) => b.min - a.min)
      .slice(0, 3)
      .map((c) => ({ ...c, label: c.min >= 240 ? `${c.name} ${Math.round(c.min / 60)} u` : `${c.name} ${c.n}×` }));
    return { chips, once };
  }, [occ, db.categories]);

  const isThisWeek = weekStart === startOfWeek(today);
  const title = compact ? "Deze week" : `Week ${isoWeek(weekStart)}`;
  const sub = `${formatDayMonth(weekStart, today)} – ${formatDayMonth(addDays(weekStart, 6), today)}`;

  const nav = (
    <>
      <IconButton icon="caret-left" label="Vorige week" onClick={() => setWeekStart((w) => addDays(w, -7))} />
      {!isThisWeek ? (
        <Button size="sm" variant="secondary" onClick={() => setWeekStart(startOfWeek(today))}>
          Vandaag
        </Button>
      ) : null}
      <IconButton icon="caret-right" label="Volgende week" onClick={() => setWeekStart((w) => addDays(w, 7))} />
    </>
  );

  return (
    <Panel
      companion={compact}
      title={title}
      sub={sub}
      actions={
        compact ? undefined : (
          <>
            {nav}
            <Button size="sm" variant="primary" icon="plus" onClick={() => setEditor({})}>
              Blok
            </Button>
          </>
        )
      }
    >
      {!compact ? (
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Weergave"
            value={span}
            onChange={(v) => {
              setSpan(v);
              try {
                localStorage.setItem(SPAN_KEY, v);
              } catch {
                /* ignore */
              }
            }}
            options={[
              { value: "5", label: "Werkweek" },
              { value: "7", label: "Hele week" },
            ]}
          />
          {summary.chips.map((c) => (
            <Tag key={c.name}>
              <span className="w-2 h-2 rounded-full" style={{ background: c.color }} aria-hidden="true" />
              {c.label}
            </Tag>
          ))}
          {summary.once ? <Tag icon="calendar-dots">{summary.once === 1 ? "1 afspraak" : `${summary.once} afspraken`}</Tag> : null}
        </div>
      ) : null}

      {allDay.length ? (
        <div className="flex flex-wrap gap-2">
          {allDay.map((o) => (
            <button key={o.key} type="button" className="chip" onClick={() => setOpenOcc(o.key)}>
              <Icon name={o.icon ?? "calendar-star"} size={16} style={{ color: o.color }} />
              {o.title}
              <span className="count">{formatDayMonth(o.date, today)}</span>
            </button>
          ))}
        </div>
      ) : null}

      {blocks.length === 0 && !compact ? (
        <div className="card flex items-start gap-3">
          <Icon name="calendar-plus" size={24} className="text-accent" />
          <div className="flex-1">
            <p className="m-0 font-semibold">Zet je vaste week neer</p>
            <p className="m-0 mt-1 text-sm text-text2">Werk, sport, vaste afspraken: één keer invullen, daarna staat het er elke week. Losse afspraken kun je ook in Taken typen, bijv. ‘vrijdag 16:00-16:45 tandarts’.</p>
            <Button size="sm" variant="primary" icon="plus" className="mt-3" onClick={() => setEditor({})}>
              Eerste blok
            </Button>
          </div>
        </div>
      ) : null}

      <WeekGrid
        days={days}
        today={today}
        blocks={blocks}
        nowMs={nowMs}
        hourPx={compact ? 20 : 44}
        compact={compact}
        onOpen={setOpenOcc}
        onEmpty={
          compact
            ? undefined
            : (date, minute) => {
                const wd = days.indexOf(date) as Weekday;
                setEditor({ seed: { kind: "routine", weekdays: [((wd % 7) as Weekday)], date, start: fromMin(minute), end: fromMin(Math.min(1439, minute + 60)) } });
              }
        }
      />

      {!compact ? (
        <ul className="m-0 p-0 list-none flex flex-wrap gap-x-4 gap-y-1 text-xs text-text2" aria-label="Legenda">
          <li className="inline-flex items-center gap-1.5">
            <Icon name="arrows-clockwise" size={14} />
            Vast — elke week
          </li>
          <li className="inline-flex items-center gap-1.5">
            <Icon name="calendar-dots" size={14} />
            Los — op datum
          </li>
          <li className="inline-flex items-center gap-1.5">
            <Icon name="calendar-x" size={14} />
            Uitzondering
          </li>
          <li className="inline-flex items-center gap-1.5 text-text3">Tik op een lege plek om iets toe te voegen</li>
        </ul>
      ) : null}

      {compact ? <div className="flex justify-end gap-1">{nav}</div> : null}

      <OccurrenceSheet occKey={openOcc} onClose={() => setOpenOcc(null)} />
      <MomentEditor open={!!editor} momentId={null} seed={editor?.seed} onClose={() => setEditor(null)} />
    </Panel>
  );
}
