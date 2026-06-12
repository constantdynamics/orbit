"use client";

import { type CSSProperties, useEffect, useMemo, useState } from "react";
import { makeId } from "@/domain/ids";
import { DAY_NAMES, DAY_NAMES_SHORT, dayIndexMonday, timeToMinutes } from "@/domain/time";
import type { WeekBlock, WeekCategory, WeekSummaryMode } from "@/domain/types";
import {
  addDays, categoryAllDayDays, categoryHours, formatHours, hexToRgba, isoWeek, makeBlock, mondayOf, rangeLabel,
} from "@/domain/week";
import { actions } from "@/store/actions";
import { useStore } from "@/store/hooks";

// Default visible window; the axis stretches automatically when blocks in the
// current view fall outside it (e.g. a 06:00 run or a shift until 23:00).
const DEFAULT_START_HOUR = 7;
const DEFAULT_END_HOUR = 21;
const HOUR_H = 56; // px per hour
const HEAD_H = 40; // px day-header height

type View = "heel" | "werk" | "weekend";
const VIEW_DAYS: Record<View, number[]> = {
  heel: [0, 1, 2, 3, 4, 5, 6],
  werk: [0, 1, 2, 3, 4],
  weekend: [5, 6],
};

const GRID_BG = `repeating-linear-gradient(to bottom, var(--border) 0, var(--border) 1px, transparent 1px, transparent ${HOUR_H}px)`;

export default function WeekPlannerPanel() {
  const planner = useStore((s) => s.weekPlanner);
  const [view, setView] = useState<View>("werk");
  const [offset, setOffset] = useState(0);
  const [sub, setSub] = useState<"week" | "agenda">("week");
  const [editing, setEditing] = useState<WeekBlock | "new" | null>(null);
  const [manageCats, setManageCats] = useState(false);
  const [, force] = useState(0);

  // Keep the "now" indicator moving.
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  const catById = useMemo(() => new Map(planner.categories.map((c) => [c.id, c])), [planner.categories]);
  const days = VIEW_DAYS[view];
  const { startHour, endHour } = useMemo(() => {
    let s = DEFAULT_START_HOUR;
    let e = DEFAULT_END_HOUR;
    for (const b of planner.blocks) {
      if (b.allDay || !days.includes(b.day)) continue;
      s = Math.min(s, Math.floor(timeToMinutes(b.start) / 60));
      e = Math.max(e, Math.ceil(timeToMinutes(b.end) / 60));
    }
    return { startHour: s, endHour: Math.max(e, s + 1) };
  }, [planner.blocks, days]);
  const hoursCount = endHour - startHour;
  const bodyH = hoursCount * HOUR_H;
  const gridStyle: CSSProperties = { height: bodyH, backgroundImage: GRID_BG };
  const monday = mondayOf(offset);
  const firstDate = addDays(monday, days[0]);
  const lastDate = addDays(monday, days[days.length - 1]);
  const todayIdx = dayIndexMonday(new Date());
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const nowVisible = offset === 0 && nowMin >= startHour * 60 && nowMin <= endHour * 60;

  const colorOf = (b: WeekBlock) => b.color || catById.get(b.categoryId)?.color || "#7c5cff";

  const badges = planner.categories
    .filter((c) => c.summary !== "none")
    .map((c) => {
      if (c.summary === "day") {
        const dd = categoryAllDayDays(planner.blocks, c.id).map((d) => DAY_NAMES[d]);
        return dd.length ? { c, value: dd.join(", ") } : null;
      }
      const h = categoryHours(planner.blocks, c.id);
      return h > 0 ? { c, value: `${formatHours(h)} uur/week` } : null;
    })
    .filter((x): x is { c: WeekCategory; value: string } => x !== null);

  const openNew = () => setEditing("new");
  const defaultDay = days.includes(todayIdx) ? todayIdx : days[0];

  return (
    <div className="panel">
      {/* ---- Header ---- */}
      <div className="wpHead">
        <div className="wpKicker">＋ DE WEEK VAN</div>
        <input
          className="wpTitleInput"
          value={planner.label}
          placeholder="naam deze week…"
          onChange={(e) => actions.setWeekLabel(e.target.value)}
        />
      </div>

      {badges.length > 0 && (
        <div className="wpBadges">
          {badges.map(({ c, value }) => (
            <span key={c.id} className="wpBadge" style={{ borderColor: hexToRgba(c.color, 0.5) }}>
              <span className="wpBadgeDot" style={{ background: c.color }} />
              {c.icon} <strong>{c.name}</strong> <span className="muted3">{value}</span>
            </span>
          ))}
        </div>
      )}

      <div className="wpNav">
        <button className="iconBtn" onClick={() => setOffset((o) => o - 1)} aria-label="Vorige week">‹</button>
        <div className="wpNavLabel">
          <span>Wk {isoWeek(firstDate)} · {rangeLabel(firstDate, lastDate)}</span>
          {offset !== 0 && <button className="chip" style={{ padding: "2px 10px", fontSize: 12 }} onClick={() => setOffset(0)}>nu</button>}
        </div>
        <button className="iconBtn" onClick={() => setOffset((o) => o + 1)} aria-label="Volgende week">›</button>
      </div>

      <div className="rowBetween" style={{ gap: 8 }}>
        <div className="chipRow">
          <button className={`chip${view === "heel" ? " active" : ""}`} onClick={() => setView("heel")}>🗓️ Hele week</button>
          <button className={`chip${view === "werk" ? " active" : ""}`} onClick={() => setView("werk")}>💼 Werkweek</button>
          <button className={`chip${view === "weekend" ? " active" : ""}`} onClick={() => setView("weekend")}>🌴 Weekend</button>
        </div>
      </div>

      <div className="rowBetween">
        <div className="chipRow">
          <button className={`chip${sub === "week" ? " active" : ""}`} onClick={() => setSub("week")}>Week</button>
          <button className={`chip${sub === "agenda" ? " active" : ""}`} onClick={() => setSub("agenda")}>Agenda</button>
        </div>
        <button className="iconBtn" title="Categorieën" onClick={() => setManageCats(true)}>🎨</button>
      </div>

      {/* ---- Body ---- */}
      {planner.blocks.length === 0 ? (
        <div className="emptyState">
          <span className="ico">📆</span>
          <p>Nog geen blokken. Tik op ＋ om je week op te bouwen.</p>
        </div>
      ) : sub === "week" ? (
        <div className="wpGridWrap">
          <div className="wpGrid">
            <div className="wpTimeCol">
              <div className="wpCorner" />
              <div className="wpTimeBody" style={{ height: bodyH }}>
                {Array.from({ length: hoursCount + 1 }, (_, i) => startHour + i).map((h) => (
                  <span key={h} className="wpTimeLabel" style={{ top: (h - startHour) * HOUR_H }}>{h}:00</span>
                ))}
              </div>
            </div>

            {days.map((d) => {
              const isToday = offset === 0 && d === todayIdx;
              const dayBlocks = planner.blocks.filter((b) => b.day === d);
              const allDay = dayBlocks.filter((b) => b.allDay);
              const timed = dayBlocks.filter((b) => !b.allDay);
              return (
                <div className="wpDayCol" key={d}>
                  <div className={`wpDayHead${isToday ? " now" : ""}`}>
                    <span className="wpDayName">{DAY_NAMES_SHORT[d]}</span>
                    <span className="wpDayDate">{addDays(monday, d).getDate()}</span>
                    {isToday && <span className="wpNuTag">NU</span>}
                  </div>
                  <div className="wpBody" style={gridStyle}>
                    {allDay.length > 0 && (
                      <div className="wpAllDayWrap">
                        {allDay.map((b) => (
                          <button key={b.id} className="wpAllDay" onClick={() => setEditing(b)}
                            style={{ background: hexToRgba(colorOf(b), 0.85), borderColor: colorOf(b) }}>
                            <span>{b.icon} {b.title}</span>
                            {b.recurring && <span className="wpRepeat">↻</span>}
                          </button>
                        ))}
                      </div>
                    )}
                    {timed.map((b) => {
                      const top = ((timeToMinutes(b.start) - startHour * 60) / 60) * HOUR_H;
                      const height = Math.max(18, ((timeToMinutes(b.end) - timeToMinutes(b.start)) / 60) * HOUR_H);
                      const col = colorOf(b);
                      return (
                        <button key={b.id} className="wpBlock" onClick={() => setEditing(b)}
                          style={{ top, height, background: hexToRgba(col, 0.85), borderColor: col }}>
                          <span className="wpBlockTitle">{b.icon} {b.title}</span>
                          <span className="wpBlockTime">{b.start}–{b.end}</span>
                          {b.recurring && <span className="wpRepeat">↻</span>}
                        </button>
                      );
                    })}
                    {isToday && nowVisible && (
                      <div className="wpNow" style={{ top: ((nowMin - startHour * 60) / 60) * HOUR_H }}>
                        <span className="wpNowDot" />
                        <span className="wpNowTime">{String(now.getHours()).padStart(2, "0")}:{String(now.getMinutes()).padStart(2, "0")}</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <AgendaView days={days} blocks={planner.blocks} colorOf={colorOf} onEdit={setEditing} />
      )}

      <button className="fab" onClick={openNew} aria-label="Blok toevoegen">＋</button>

      {editing && (
        <BlockModal
          block={editing === "new" ? null : editing}
          categories={planner.categories}
          defaultDay={defaultDay}
          onClose={() => setEditing(null)}
          onManageCats={() => { setEditing(null); setManageCats(true); }}
        />
      )}
      {manageCats && <CategoryModal categories={planner.categories} onClose={() => setManageCats(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
function AgendaView({ days, blocks, colorOf, onEdit }: {
  days: number[]; blocks: WeekBlock[]; colorOf: (b: WeekBlock) => string; onEdit: (b: WeekBlock) => void;
}) {
  return (
    <div className="wpAgenda">
      {days.map((d) => {
        const items = blocks
          .filter((b) => b.day === d)
          // All-day first, then by start time. (A comparator must be
          // symmetric — `a.allDay ? -1 : …` broke ties between two all-days.)
          .sort((a, b) => {
            if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
            return timeToMinutes(a.start) - timeToMinutes(b.start);
          });
        if (items.length === 0) return null;
        return (
          <div className="card tight stack" key={d}>
            <span className="wpAgendaHead">{DAY_NAMES[d]}</span>
            {items.map((b) => (
              <button key={b.id} className="wpAgendaItem" onClick={() => onEdit(b)}>
                <span className="wpDot" style={{ background: colorOf(b) }} />
                <span className="wpAgendaTime">{b.allDay ? "hele dag" : `${b.start}–${b.end}`}</span>
                <span className="wpAgendaTitle">{b.icon} {b.title}</span>
                {b.recurring && <span className="wpRepeat" style={{ position: "static" }}>↻</span>}
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
function BlockModal({ block, categories, defaultDay, onClose, onManageCats }: {
  block: WeekBlock | null;
  categories: WeekCategory[];
  defaultDay: number;
  onClose: () => void;
  onManageCats: () => void;
}) {
  const [title, setTitle] = useState(block?.title ?? "");
  const [icon, setIcon] = useState(block?.icon ?? "📌");
  const [categoryId, setCategoryId] = useState(block?.categoryId ?? categories[0]?.id ?? "");
  const [day, setDay] = useState(block?.day ?? defaultDay);
  const [allDay, setAllDay] = useState(block?.allDay ?? false);
  const [start, setStart] = useState(block?.start ?? "09:00");
  const [end, setEnd] = useState(block?.end ?? "10:00");
  const [recurring, setRecurring] = useState(block?.recurring ?? true);
  const [useColor, setUseColor] = useState(Boolean(block?.color));
  const [color, setColor] = useState(block?.color ?? "#7c5cff");
  const [err, setErr] = useState<string | null>(null);

  const save = () => {
    if (!title.trim()) return setErr("Geef het blok een naam.");
    if (!allDay && timeToMinutes(end) <= timeToMinutes(start)) return setErr("Eindtijd moet na de starttijd liggen.");
    actions.upsertBlock(makeBlock({
      id: block?.id,
      title: title.trim(),
      icon: icon.trim(),
      categoryId,
      day,
      allDay,
      start,
      end,
      recurring,
      color: useColor ? color : null,
      demo: block?.demo ?? false,
    }));
    onClose();
  };

  const remove = () => {
    if (block && confirm("Dit blok verwijderen?")) {
      actions.deleteBlock(block.id);
      onClose();
    }
  };

  return (
    <div className="modalOverlay" onClick={onClose}>
      <div className="modal stack" onClick={(e) => e.stopPropagation()}>
        <div className="rowBetween">
          <strong>{block ? "Blok bewerken" : "Nieuw blok"}</strong>
          <button className="iconBtn" onClick={onClose}>✕</button>
        </div>

        <div className="rowGap">
          <input className="input" style={{ width: 56, textAlign: "center" }} value={icon} maxLength={2} onChange={(e) => setIcon(e.target.value)} />
          <input className="input" placeholder="Naam, bijv. Werk (thuis)" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        </div>

        <div className="field">
          <label>Categorie</label>
          <div className="rowGap">
            <select className="select" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
            </select>
            <button className="iconBtn" title="Categorieën beheren" onClick={onManageCats}>🎨</button>
          </div>
        </div>

        <div className="field">
          <label>Dag</label>
          <select className="select" value={day} onChange={(e) => setDay(Number(e.target.value))}>
            {DAY_NAMES.map((n, i) => <option key={i} value={i}>{n}</option>)}
          </select>
        </div>

        <label className="rowBetween" style={{ cursor: "pointer" }}>
          <span>Hele dag</span>
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
        </label>

        {!allDay && (
          <div className="grid2">
            <div className="field"><label>Start</label><input className="input" type="time" value={start} onChange={(e) => setStart(e.target.value)} /></div>
            <div className="field"><label>Einde</label><input className="input" type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
          </div>
        )}

        <label className="rowBetween" style={{ cursor: "pointer" }}>
          <span>Elke week herhalen</span>
          <input type="checkbox" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} />
        </label>

        <label className="rowBetween" style={{ cursor: "pointer" }}>
          <span>Eigen kleur</span>
          <span className="rowGap">
            {useColor && <input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: 30, height: 30, border: "none", background: "none" }} />}
            <input type="checkbox" checked={useColor} onChange={(e) => setUseColor(e.target.checked)} />
          </span>
        </label>

        {err && <p className="muted3" style={{ color: "#ef4444" }}>{err}</p>}

        <div className="grid2">
          <button className="btn btnPrimary btnBlock" onClick={save}>Opslaan</button>
          {block
            ? <button className="btn btnDanger btnBlock" onClick={remove}>Verwijderen</button>
            : <button className="btn btnGhost btnBlock" onClick={onClose}>Annuleren</button>}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
const SUMMARY_LABELS: { v: WeekSummaryMode; label: string }[] = [
  { v: "none", label: "Geen" },
  { v: "hours", label: "Uren/week" },
  { v: "day", label: "Dag" },
];

function CategoryModal({ categories, onClose }: { categories: WeekCategory[]; onClose: () => void }) {
  const addCategory = () =>
    actions.upsertWeekCategory({ id: makeId("wc"), name: "Nieuwe categorie", color: "#6c63ff", icon: "🏷️", summary: "none" });

  return (
    <div className="modalOverlay" onClick={onClose}>
      <div className="modal stack" onClick={(e) => e.stopPropagation()}>
        <div className="rowBetween">
          <strong>Categorieën</strong>
          <button className="iconBtn" onClick={onClose}>✕</button>
        </div>
        <p className="muted3">Kleur bepaalt de blokken. Zet ‘Uren/week’ of ‘Dag’ aan om een categorie bovenin samen te vatten.</p>

        {categories.map((c) => (
          <div className="card tight stack" key={c.id}>
            <div className="rowGap">
              <input type="color" value={c.color} onChange={(e) => actions.upsertWeekCategory({ ...c, color: e.target.value })} style={{ width: 34, height: 34, border: "none", background: "none", flex: "0 0 auto" }} />
              <input className="input" style={{ width: 48, textAlign: "center", flex: "0 0 auto" }} value={c.icon} maxLength={2} onChange={(e) => actions.upsertWeekCategory({ ...c, icon: e.target.value })} />
              <input className="input" value={c.name} onChange={(e) => actions.upsertWeekCategory({ ...c, name: e.target.value })} />
            </div>
            <div className="rowGap">
              <select className="select" value={c.summary} onChange={(e) => actions.upsertWeekCategory({ ...c, summary: e.target.value as WeekSummaryMode })}>
                {SUMMARY_LABELS.map((s) => <option key={s.v} value={s.v}>Samenvatten: {s.label}</option>)}
              </select>
              <button className="iconBtn" title="Verwijderen" onClick={() => { if (confirm(`“${c.name}” en bijbehorende blokken verwijderen?`)) actions.deleteWeekCategory(c.id); }}>🗑️</button>
            </div>
          </div>
        ))}

        <button className="btn btnBlock" onClick={addCategory}>＋ Nieuwe categorie</button>
      </div>
    </div>
  );
}
