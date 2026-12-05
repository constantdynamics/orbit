"use client";
import { useEffect, useMemo, useState } from "react";
import { addDays, daysBetween, formatDayMonth, fromMin, isoWeek, startOfWeek } from "@/domain/dates";
import { DEFAULT_FREE_DAYS, freeDaysBetween } from "@/domain/freedays";
import type { DateKey, Weekday } from "@/domain/types";
import { useDb, useNow, useToday } from "@/store/hooks";
import { occurrencesRange } from "@/store/selectors";
import { MomentEditor, type MomentDraftSeed } from "@/ui/agenda/MomentEditor";
import { OccurrenceSheet } from "@/ui/agenda/OccurrenceSheet";
import { weekBlocks, WeekGrid } from "@/ui/agenda/WeekGrid";
import { Button, Icon, IconButton, Planet, Segmented, Tag } from "@/ui/kit";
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
  const freeDays = db.meta.settings.freeDays;
  const free = useMemo(() => freeDaysBetween(days[0], days[days.length - 1], freeDays ?? DEFAULT_FREE_DAYS), [days, freeDays]);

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
    <div className="flex items-center gap-1.5">
      <IconButton icon="caret-left" label="Vorige week" tonal onClick={() => setWeekStart((w) => addDays(w, -7))} />
      {!isThisWeek ? (
        <Button size="sm" variant="secondary" className="px-3.5" onClick={() => setWeekStart(startOfWeek(today))}>
          Vandaag
        </Button>
      ) : null}
      <IconButton icon="caret-right" label="Volgende week" tonal onClick={() => setWeekStart((w) => addDays(w, 7))} />
    </div>
  );

  const grid = (
    <WeekGrid
      days={days}
      today={today}
      blocks={blocks}
      nowMs={nowMs}
      hourPx={compact ? 34 : 30}
      compact={compact}
      onOpen={setOpenOcc}
      free={free}
      onEmpty={
        compact
          ? undefined
          : (date, minute) => {
              const wd = days.indexOf(date) as Weekday;
              setEditor({ seed: { kind: "routine", weekdays: [((wd % 7) as Weekday)], date, start: fromMin(minute), end: fromMin(Math.min(1439, minute + 60)) } });
            }
      }
    />
  );

  return (
    <Panel companion={compact} title={title} sub={sub} stackGap="1rem" actions={compact ? undefined : nav}>
      {!compact ? (
        <div className="week-tools">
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
          <Button variant="primary" icon="plus" className="week-blok" onClick={() => setEditor({})}>
            Blok
          </Button>
        </div>
      ) : null}

      {!compact && (summary.chips.length || summary.once) ? (
        <div className="week-summary">
          {summary.chips.map((c) => (
            <Tag key={c.name}>
              <Planet color={c.color} size={12} />
              <span className="tnum">{c.label}</span>
            </Tag>
          ))}
          {summary.once ? (
            <Tag icon="calendar-dots">
              <span className="tnum">{summary.once === 1 ? "1 afspraak" : `${summary.once} afspraken`}</span>
            </Tag>
          ) : null}
        </div>
      ) : null}

      {allDay.length ? (
        <div className="flex flex-wrap gap-2">
          {allDay.map((o) => (
            <button key={o.key} type="button" className="chip" onClick={() => setOpenOcc(o.key)}>
              <Planet color={o.color} size={10} />
              {o.title}
              <span className="count">{formatDayMonth(o.date, today)}</span>
            </button>
          ))}
        </div>
      ) : null}

      {/* Not in a week with free days: there the fixed week is empty because it is skipped. */}
      {blocks.length === 0 && !compact && Object.keys(free).length === 0 ? (
        <div className="card flex items-start gap-3.5">
          <span className="bubble w-12 h-12 text-accent" aria-hidden="true">
            <Icon name="calendar-plus" size={24} />
          </span>
          <div className="flex-1 min-w-0">
            <p className="m-0 text-lg font-semibold leading-tight">Zet je vaste week neer</p>
            <p className="m-0 mt-1.5 font-body text-sm leading-normal text-text2">Werk, sport, vaste afspraken: één keer invullen, daarna staat het er elke week. Losse afspraken kun je ook in Taken typen, bijv. ‘vrijdag 16:00-16:45 tandarts’.</p>
            <Button size="sm" variant="primary" icon="plus" className="mt-3" onClick={() => setEditor({})}>
              Eerste blok
            </Button>
          </div>
        </div>
      ) : null}

      {compact ? grid : <div className="card week-card">{grid}</div>}

      {!compact ? (
        <ul className="week-legend" aria-label="Legenda">
          <li>
            <span className="wk-swatch" data-kind="vast" aria-hidden="true" />
            Vast — elke week
          </li>
          <li>
            <span className="wk-swatch" data-kind="los" aria-hidden="true" />
            Los — op datum
          </li>
          <li>
            <span className="wk-swatch" data-kind="skip" aria-hidden="true" />
            Uitzondering
          </li>
          <li className="week-hint">Tik op een lege plek om iets toe te voegen</li>
        </ul>
      ) : null}

      {compact ? <div className="flex justify-end">{nav}</div> : null}

      <OccurrenceSheet occKey={openOcc} onClose={() => setOpenOcc(null)} />
      <MomentEditor open={!!editor} momentId={null} seed={editor?.seed} onClose={() => setEditor(null)} />
    </Panel>
  );
}
