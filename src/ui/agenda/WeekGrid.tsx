"use client";
import { useMemo } from "react";
import { parseOccurrenceKey } from "@/domain/agenda";
import { atMin, DAY_SHORT, toMin, weekdayOf } from "@/domain/dates";
import type { Collections, DateKey, Occurrence } from "@/domain/types";
import { cx, Icon } from "@/ui/kit";

export type GridBlock = {
  key: string;
  date: DateKey;
  title: string;
  startMin: number;
  endMin: number;
  color: string;
  icon: string | null;
  routine: boolean;
  skipped: boolean;
  changed: boolean;
};

/** Occurrences (and skipped ones, as ghosts) laid out per day column. */
export function weekBlocks(db: Collections, days: DateKey[], occ: Occurrence[]): { blocks: GridBlock[]; allDay: Occurrence[] } {
  const inWeek = new Set(days);
  const blocks: GridBlock[] = [];
  const allDay: Occurrence[] = [];
  for (const o of occ) {
    if (!inWeek.has(o.date)) continue;
    if (o.allDay) {
      allDay.push(o);
      continue;
    }
    const s = toMin(o.start);
    const dayStart = atMin(o.date, 0);
    const e = Math.min(1440, Math.round((o.endMs - dayStart) / 60_000));
    blocks.push({ key: o.key, date: o.date, title: o.title, startMin: s, endMin: Math.max(s + 15, e), color: o.color, icon: o.icon, routine: o.kind === "routine", skipped: false, changed: o.changed });
  }
  for (const ex of Object.values(db.exceptions)) {
    if (ex.deletedAt || !ex.skip || !inWeek.has(ex.date)) continue;
    const m = db.moments[ex.momentId];
    if (!m || m.deletedAt || m.kind !== "routine" || m.allDay) continue;
    const cat = m.categoryId ? db.categories[m.categoryId] : null;
    const s = toMin(m.start);
    let e = toMin(m.end);
    if (e <= s) e = 1440;
    blocks.push({ key: `${m.id}@${ex.date}`, date: ex.date, title: m.title, startMin: s, endMin: e, color: m.color ?? cat?.color ?? "#7AA2FF", icon: m.icon, routine: true, skipped: true, changed: false });
  }
  return { blocks, allDay };
}

type Placed = GridBlock & { left: number; width: number; z: number };

function place(blocks: GridBlock[]): Placed[] {
  const bg = blocks.filter((b) => b.endMin - b.startMin >= 120);
  const fg = blocks.filter((b) => b.endMin - b.startMin < 120).sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
  const out: Placed[] = bg.map((b) => ({ ...b, left: 0, width: 100, z: 1 }));
  // Greedy lanes for short items; clusters share the available width.
  let cluster: { b: GridBlock; lane: number }[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const n = Math.max(1, ...cluster.map((c) => c.lane + 1));
    for (const { b, lane } of cluster) {
      const overBg = bg.some((x) => x.date === b.date && x.startMin < b.endMin && b.startMin < x.endMin);
      const inset = overBg ? 22 : 0;
      const w = (100 - inset) / n;
      out.push({ ...b, left: inset + lane * w, width: w, z: 2 });
    }
    cluster = [];
  };
  for (const b of fg) {
    if (b.startMin >= clusterEnd && cluster.length) flush();
    const used = new Set(cluster.filter((c) => c.b.endMin > b.startMin).map((c) => c.lane));
    let lane = 0;
    while (used.has(lane)) lane++;
    cluster.push({ b, lane });
    clusterEnd = Math.max(clusterEnd, b.endMin);
  }
  if (cluster.length) flush();
  return out;
}

export function WeekGrid({
  days,
  today,
  blocks,
  nowMs,
  hourPx,
  compact,
  onOpen,
  onEmpty,
}: {
  days: DateKey[];
  today: DateKey;
  blocks: GridBlock[];
  nowMs: number;
  hourPx: number;
  compact?: boolean;
  onOpen: (key: string) => void;
  onEmpty?: (date: DateKey, minute: number) => void;
}) {
  const [from, to] = useMemo(() => {
    let a = 7 * 60;
    let b = 23 * 60;
    for (const x of blocks) {
      a = Math.min(a, Math.floor(x.startMin / 60) * 60);
      b = Math.max(b, Math.ceil(x.endMin / 60) * 60);
    }
    return [Math.max(0, a), Math.min(1440, b)];
  }, [blocks]);
  const px = hourPx / 60;
  const height = (to - from) * px;
  const hours: number[] = [];
  for (let h = from; h <= to; h += 60) hours.push(h);
  const nowMin = Math.floor((nowMs - atMin(today, 0)) / 60_000);
  const gutter = compact ? 28 : 36;

  const byDay = useMemo(() => {
    const m = new Map<DateKey, Placed[]>();
    for (const d of days) m.set(d, place(blocks.filter((b) => b.date === d)));
    return m;
  }, [blocks, days]);

  return (
    <div className="relative">
      {/* Day headers */}
      <div className="grid sticky top-0 z-10 bg-bg" style={{ gridTemplateColumns: `${gutter}px repeat(${days.length}, minmax(0, 1fr))` }}>
        <span />
        {days.map((d) => {
          const isToday = d === today;
          const n = Number(d.slice(8, 10));
          return (
            <div key={d} className="flex flex-col items-center py-1.5" aria-current={isToday ? "date" : undefined}>
              <span className={cx("text-[0.7rem] uppercase tracking-wide", isToday ? "text-accent font-semibold" : "text-text3")}>{DAY_SHORT[weekdayOf(d)]}</span>
              <span className={cx("grid place-items-center tnum font-semibold rounded-full", compact ? "w-6 h-6 text-xs" : "w-8 h-8 text-sm", isToday ? "bg-accent text-on-accent" : "text-text")}>{n}</span>
            </div>
          );
        })}
      </div>

      <div className="grid" style={{ gridTemplateColumns: `${gutter}px repeat(${days.length}, minmax(0, 1fr))` }}>
        {/* Hour labels */}
        <div className="relative" style={{ height }} aria-hidden="true">
          {hours.map((h, i) =>
            compact && i % 2 ? null : (
              <span key={h} className="absolute right-1.5 text-[0.65rem] text-text3 tnum -translate-y-1/2" style={{ top: (h - from) * px }}>
                {String(h / 60).padStart(2, "0")}
              </span>
            ),
          )}
        </div>
        {days.map((d) => (
          <div
            key={d}
            className="relative border-l border-line"
            style={{ height, background: d === today ? "color-mix(in srgb, var(--accent) 5%, transparent)" : undefined }}
            onClick={(e) => {
              if (!onEmpty || e.target !== e.currentTarget) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const minute = from + Math.floor((e.clientY - rect.top) / px / 30) * 30;
              onEmpty(d, minute);
            }}
          >
            {hours.map((h) => (
              <span key={h} className="absolute left-0 right-0 border-t border-line pointer-events-none" style={{ top: (h - from) * px, opacity: 0.55 }} aria-hidden="true" />
            ))}
            {(byDay.get(d) ?? []).map((b) => {
              const top = (Math.max(b.startMin, from) - from) * px;
              const h = Math.max(compact ? 10 : 20, (Math.min(b.endMin, to) - Math.max(b.startMin, from)) * px - 2);
              const tall = h >= 34;
              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => onOpen(b.key)}
                  className={cx("absolute overflow-hidden text-left rounded-md px-1 py-0.5 leading-tight", b.skipped && "border border-dashed")}
                  style={{
                    top,
                    height: h,
                    left: `calc(${b.left}% + 2px)`,
                    width: `calc(${b.width}% - 4px)`,
                    zIndex: b.z,
                    background: b.skipped ? "transparent" : `color-mix(in srgb, ${b.color} ${b.z === 1 ? 16 : 30}%, var(--bg))`,
                    borderColor: b.skipped ? b.color : undefined,
                    boxShadow: b.skipped ? undefined : `inset 3px 0 0 ${b.color}`,
                    color: "var(--text)",
                  }}
                  aria-label={`${b.title}, ${fmt(b.startMin)}–${fmt(b.endMin)}${b.skipped ? ", deze week niet" : ""}${b.changed ? ", deze week aangepast" : ""}${b.routine ? ", vast" : ", los"}`}
                >
                  {!compact || tall ? (
                    <>
                      <span className={cx("block truncate font-semibold", compact ? "text-[0.6rem]" : "text-[0.7rem]", b.skipped && "line-through text-text2")}>{b.title}</span>
                      {tall && !compact ? <span className="block truncate text-[0.65rem] text-text2 tnum">{b.skipped ? "deze week niet" : `${fmt(b.startMin)}`}</span> : null}
                    </>
                  ) : null}
                  {!b.routine && !compact && tall ? <Icon name="calendar-dots" size={11} className="absolute right-1 bottom-1 text-text2" /> : null}
                  {b.changed && !compact ? <Icon name="calendar-x" size={11} className="absolute right-1 top-1 text-warning" /> : null}
                </button>
              );
            })}
            {d === today && nowMin >= from && nowMin <= to ? (
              <span className="absolute left-0 right-0 pointer-events-none" style={{ top: (nowMin - from) * px, zIndex: 3 }} aria-hidden="true">
                <span className="absolute -left-1 -top-1 w-2 h-2 rounded-full" style={{ background: "var(--accent2)" }} />
                <span className="block h-0.5" style={{ background: "var(--accent2)" }} />
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

const fmt = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export function occurrenceKeyDate(key: string): DateKey | null {
  return parseOccurrenceKey(key)?.date ?? null;
}
