"use client";
import { useMemo, type CSSProperties } from "react";
import { DEFAULT_MOMENT_COLOR, NO_ICON, parseOccurrenceKey } from "@/domain/agenda";
import { atMin, DAY_SHORT, toMin, weekdayOf } from "@/domain/dates";
import { freeDayLabel, type FreeDay } from "@/domain/freedays";
import type { Collections, DateKey, Occurrence } from "@/domain/types";
import { useSettings } from "@/store/hooks";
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
    blocks.push({ key: `${m.id}@${ex.date}`, date: ex.date, title: m.title, startMin: s, endMin: e, color: m.color ?? cat?.color ?? DEFAULT_MOMENT_COLOR, icon: m.icon === NO_ICON ? null : m.icon, routine: true, skipped: true, changed: false });
  }
  return { blocks, allDay };
}

type Placed = GridBlock & { left: number; width: number; z: number; onTop: boolean };

/**
 * Long blocks (two hours or more) fill the column (z1); shorter ones go in greedy lanes on
 * top (z2). A short block over a long one is inset a few px on each side (SPEC §6c "los op").
 */
function place(blocks: GridBlock[]): Placed[] {
  const bg = blocks.filter((b) => b.endMin - b.startMin >= 120);
  const fg = blocks.filter((b) => b.endMin - b.startMin < 120).sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
  const out: Placed[] = bg.map((b) => ({ ...b, left: 0, width: 100, z: 1, onTop: false }));
  // Greedy lanes for short items; clusters share the available width.
  let cluster: { b: GridBlock; lane: number }[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const n = Math.max(1, ...cluster.map((c) => c.lane + 1));
    for (const { b, lane } of cluster) {
      const overBg = bg.some((x) => x.date === b.date && x.startMin < b.endMin && b.startMin < x.endMin);
      out.push({ ...b, left: (lane * 100) / n, width: 100 / n, z: 2, onTop: overBg });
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

/**
 * The week as a grid of day columns (SPEC §6c). Block kinds: "vast" (routine) is a light
 * tint with a soft border, "los" (one-off) a stronger tint with a solid border, a skipped
 * routine is dashed and transparent. Fills are mixed over the surface, so stacked blocks
 * stay opaque. The now line is a crisp accent-2 line with a dot (no glow).
 */
export function WeekGrid({
  days,
  today,
  blocks,
  nowMs,
  hourPx,
  compact,
  onOpen,
  onEmpty,
  free,
}: {
  days: DateKey[];
  today: DateKey;
  blocks: GridBlock[];
  nowMs: number;
  hourPx: number;
  compact?: boolean;
  onOpen: (key: string) => void;
  onEmpty?: (date: DateKey, minute: number) => void;
  /** Free days in view (freeDaysBetween): a quiet "Koningsdag · vrij" tag under the day header. */
  free?: Record<DateKey, FreeDay>;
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
  // A line and a label every two hours, on the odd hours (07, 09, … 23).
  const marks: number[] = [];
  for (let h = from; h <= to; h += 60) if ((h / 60) % 2 === 1) marks.push(h);
  const nowMin = Math.floor((nowMs - atMin(today, 0)) / 60_000);
  const wide = days.length > 5;
  // Title line box in px (.wk-title: 11.5px, or 10px with 7 columns / compact; line-height 1.15;
  // rem, so it follows the text size). Used to show whole title lines only.
  const textScale = useSettings().theme.textScale ?? 1;
  const titleLinePx = (wide || compact ? 10 : 11.5) * 1.15 * textScale;
  const cols = { gridTemplateColumns: `var(--wk-gutter) repeat(${days.length}, minmax(0, 1fr))` } as CSSProperties;

  const byDay = useMemo(() => {
    const m = new Map<DateKey, Placed[]>();
    for (const d of days) m.set(d, place(blocks.filter((b) => b.date === d)));
    return m;
  }, [blocks, days]);

  return (
    <div className={cx("wk", compact && "wk-compact", wide && "wk-7")}>
      {/* Day headers */}
      <div className="wk-head" style={cols} data-free={days.some((d) => free?.[d]) || undefined}>
        <span />
        {days.map((d) => {
          const isToday = d === today;
          const fd = free?.[d];
          const label = fd ? freeDayLabel(fd) : null;
          return (
            <div key={d} className="wk-day" data-today={isToday || undefined} data-free={fd ? true : undefined} aria-current={isToday ? "date" : undefined}>
              <span className="wk-dname">{DAY_SHORT[weekdayOf(d)]}</span>
              <span className="wk-dnum tnum">{Number(d.slice(8, 10))}</span>
              {label ? (
                // Narrow columns show only "vrij" (the full name stays in the title and for
                // screen readers); wide columns show the whole label, truncated.
                <span className="wk-free" title={label}>
                  <span className="wk-free-long">{label}</span>
                  <span className="wk-free-short" aria-hidden="true">
                    vrij
                  </span>
                  <span className="wk-free-sr">{label}</span>
                </span>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="wk-body" style={cols}>
        {/* Hour lines (behind the columns) and labels */}
        {marks.map((h) => (
          <span key={`l${h}`} className="wk-line" style={{ top: (h - from) * px }} aria-hidden="true" />
        ))}
        <div className="wk-hours" style={{ height }} aria-hidden="true">
          {marks.map((h) => (
            <span key={h} className="wk-hour tnum" style={{ top: Math.max(0, (h - from) * px - 6) }}>
              {String(h / 60).padStart(2, "0")}
            </span>
          ))}
        </div>
        {days.map((d) => (
          <div
            key={d}
            className="wk-col"
            data-today={d === today || undefined}
            style={{ height }}
            onClick={(e) => {
              if (!onEmpty || e.target !== e.currentTarget) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const minute = from + Math.floor((e.clientY - rect.top) / px / 30) * 30;
              onEmpty(d, minute);
            }}
          >
            {(byDay.get(d) ?? []).map((b) => {
              const top = (Math.max(b.startMin, from) - from) * px;
              const h = Math.max(compact ? 10 : 20, (Math.min(b.endMin, to) - Math.max(b.startMin, from)) * px - 1);
              const kind = b.skipped ? "skip" : b.routine ? "vast" : "los";
              const inset = b.onTop ? (compact ? 2 : 3) : 0;
              const showTitle = h >= (compact ? 16 : 18);
              const showTime = !compact && h >= 50;
              // Whole lines only (no half-clipped second line like "Hard-/lo"): the room under the
              // border, top padding, marker and gap (≈9.5px), minus the time line when it shows.
              const titleLines = Math.max(1, Math.floor((h - 9.5 - (showTime ? 14 * textScale : 0)) / titleLinePx));
              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => onOpen(b.key)}
                  className="wk-block"
                  data-kind={kind}
                  data-ontop={b.onTop || undefined}
                  style={
                    {
                      top,
                      height: h,
                      // On top of a long block: inset by --ot on the left (3px, or a quarter of
                      // a wide column so the title underneath stays readable) and 3px on the right.
                      left: b.onTop ? `calc(var(--ot) + (100% - var(--ot) - ${inset}px) * ${b.left / 100})` : `${b.left}%`,
                      width: b.onTop ? `calc((100% - var(--ot) - ${inset}px) * ${b.width / 100})` : `${b.width}%`,
                      zIndex: b.z,
                      ["--cat" as string]: b.color,
                    } as CSSProperties
                  }
                  aria-label={`${b.title}, ${fmt(b.startMin)}–${fmt(b.endMin)}${b.skipped ? ", deze week niet" : ""}${b.changed ? ", deze week aangepast" : ""}${b.routine ? ", vast" : ", los"}`}
                >
                  <span className="wk-marker" aria-hidden="true" />
                  {showTitle ? (
                    <span className="wk-title" lang="nl" style={{ maxHeight: `${titleLines * 1.15}em` }}>
                      {b.title}
                    </span>
                  ) : null}
                  {/* A space between title and time (ignored by the flex layout) keeps the visible
                      text a readable part of the aria-label (axe label-content-name-mismatch). */}
                  {" "}
                  {/* The time and the note repeat the aria-label. */}
                  {b.skipped && h >= 40 && !compact ? (
                    <span className="wk-note" aria-hidden="true">
                      deze week niet
                    </span>
                  ) : showTime ? (
                    <span className="wk-time tnum" aria-hidden="true">{`${fmt(b.startMin)}–${fmt(b.endMin)}`}</span>
                  ) : null}
                  {b.changed && !compact ? <Icon name="calendar-x" size={11} className="wk-changed" /> : null}
                </button>
              );
            })}
            {d === today && nowMin >= from && nowMin <= to ? <span className="wk-now" style={{ top: (nowMin - from) * px - 1 }} aria-hidden="true" /> : null}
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
