"use client";
import { useState } from "react";
import { DEFAULT_MOMENT_COLOR, NO_ICON } from "@/domain/agenda";
import { DAY_SHORT, todayKey } from "@/domain/dates";
import { newId } from "@/domain/ids";
import { CATEGORY_IDS } from "@/domain/seed";
import type { DateKey, DocMeta, HHMM, Moment, OnceMoment, PrepStep, RoutineMoment, Weekday } from "@/domain/types";
import { actions } from "@/store/actions";
import { useDb } from "@/store/hooks";
import { sortedCategories } from "@/store/selectors";
import { Button, Chip, Field, Icon, IconButton, Planet, Segmented, Sheet, SwitchRow } from "@/ui/kit";
import { IconPicker } from "@/ui/kit/IconPicker";

export type MomentDraftSeed = { kind?: "routine" | "once"; date?: DateKey; start?: HHMM; end?: HHMM; weekdays?: Weekday[]; title?: string };

export const PREP_OFFSETS: { value: number; label: string }[] = [
  { value: 0, label: "Bij de start" },
  { value: 5, label: "5 min ervoor" },
  { value: 10, label: "10 min ervoor" },
  { value: 15, label: "15 min ervoor" },
  { value: 30, label: "30 min ervoor" },
  { value: 45, label: "45 min ervoor" },
  { value: 60, label: "1 uur ervoor" },
  { value: 90, label: "1,5 uur ervoor" },
  { value: 120, label: "2 uur ervoor" },
  { value: 180, label: "3 uur ervoor" },
  { value: 1440, label: "1 dag ervoor" },
];

export function offsetLabel(min: number): string {
  return PREP_OFFSETS.find((o) => o.value === min)?.label ?? (min < 60 ? `${min} min ervoor` : `${Math.round((min / 60) * 10) / 10} uur ervoor`);
}

/** Create (momentId = null) or edit a block: fixed weekly or one-off, with preparation steps. */
export function MomentEditor({ open, momentId, seed, onClose }: { open: boolean; momentId: string | null; seed?: MomentDraftSeed; onClose: () => void }) {
  const db = useDb();
  const m = momentId ? db.moments[momentId] : undefined;
  const title = m ? (m.kind === "routine" ? "Vast blok bewerken" : "Afspraak bewerken") : seed?.kind === "once" ? "Nieuwe afspraak" : "Nieuw blok";
  return (
    <Sheet open={open && (!momentId || (!!m && !m.deletedAt))} onClose={onClose} title={title}>
      {open ? <Form key={momentId ?? "new"} moment={m ?? null} seed={seed} onClose={onClose} /> : null}
    </Sheet>
  );
}

function Form({ moment, seed, onClose }: { moment: Moment | null; seed?: MomentDraftSeed; onClose: () => void }) {
  const db = useDb();
  const categories = sortedCategories(db);
  const [title, setTitle] = useState(moment?.title ?? seed?.title ?? "");
  const [kind, setKind] = useState<Moment["kind"]>(moment?.kind ?? seed?.kind ?? "routine");
  const [weekdays, setWeekdays] = useState<Weekday[]>(moment?.kind === "routine" ? moment.weekdays : seed?.weekdays ?? []);
  const [date, setDate] = useState<DateKey>(moment?.kind === "once" ? moment.date : seed?.date ?? todayKey());
  const [start, setStart] = useState<HHMM>(moment?.start ?? seed?.start ?? "09:00");
  const [end, setEnd] = useState<HHMM>(moment?.end ?? seed?.end ?? "10:00");
  const [allDay, setAllDay] = useState(moment?.allDay ?? false);
  const [categoryId, setCategoryId] = useState<string | null>(moment ? moment.categoryId : seed?.kind === "once" ? CATEGORY_IDS.afspraak : null);
  const [icon, setIcon] = useState<string | null>(moment?.icon ?? null);
  const [prep, setPrep] = useState<PrepStep[]>(moment?.prep ?? []);
  const [remindAtStart, setRemindAtStart] = useState(moment?.remindAtStart ?? true);
  const [notes, setNotes] = useState(moment?.notes ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const cat = categoryId ? db.categories[categoryId] : null;
  const liveCat = cat && !cat.deletedAt ? cat : null;
  // What the block shows: its own icon, else the category icon; NO_ICON = none (a planet dot).
  const shownIcon = icon === NO_ICON ? null : icon ?? liveCat?.icon ?? null;
  const valid = title.trim() && (kind === "once" ? !!date : weekdays.length > 0) && (allDay || (start && end && start !== end));

  const save = () => {
    if (!valid) return;
    const base = {
      title: title.trim(),
      categoryId,
      icon,
      color: null,
      start: allDay ? "00:00" : start,
      end: allDay ? "23:59" : end,
      allDay,
      notes,
      prep: prep.filter((p) => p.title.trim()).map((p) => ({ ...p, title: p.title.trim() })),
      remindAtStart,
    };
    const full =
      kind === "routine"
        ? ({ ...base, kind, weekdays: [...weekdays].sort((a, b) => a - b), from: moment?.kind === "routine" ? moment.from : null, until: moment?.kind === "routine" ? moment.until : null } as Omit<RoutineMoment, keyof DocMeta>)
        : ({ ...base, kind, date } as Omit<OnceMoment, keyof DocMeta>);
    if (moment) actions.updateMoment(moment.id, full as Partial<Moment>);
    else actions.addMoment(full);
    onClose();
  };

  const toggleDay = (d: Weekday) => setWeekdays((w) => (w.includes(d) ? w.filter((x) => x !== d) : [...w, d]));
  const updateStep = (id: string, patch: Partial<PrepStep>) => setPrep((p) => p.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field label="Wat">
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Bijv. Hardlopen, Werk, Tandarts" required />
      </Field>

      <div className="field">
        <span>Herhaling</span>
        <Segmented
          className="w-full"
          label="Herhaling"
          value={kind}
          onChange={setKind}
          options={[
            { value: "routine", label: "Vast · elke week" },
            { value: "once", label: "Los · op datum" },
          ]}
        />
      </div>

      {kind === "routine" ? (
        <div className="field">
          <span>Op welke dagen?</span>
          <div className="me-days" role="group" aria-label="Dagen">
            {DAY_SHORT.map((d, i) => (
              <button
                key={d}
                type="button"
                aria-pressed={weekdays.includes(i as Weekday)}
                onClick={() => toggleDay(i as Weekday)}
                className="me-day"
              >
                {d}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <Field label="Datum">
          <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
      )}

      <div className="flex flex-col gap-2">
        <SwitchRow title="Hele dag" checked={allDay} onChange={setAllDay} />
        {!allDay ? (
          <div className="grid grid-cols-2 gap-2">
            <Field label="Van">
              <input type="time" className="input" value={start} onChange={(e) => setStart(e.target.value)} required />
            </Field>
            <Field label="Tot" hint={end <= start ? "Eindigt de volgende dag" : undefined}>
              <input type="time" className="input" value={end} onChange={(e) => setEnd(e.target.value)} required />
            </Field>
          </div>
        ) : null}
      </div>

      <div className="field">
        <span>Categorie</span>
        <div className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <Chip key={c.id} active={categoryId === c.id} onClick={() => setCategoryId(c.id)}>
              <Planet color={c.color} size={10} />
              {c.name}
            </Chip>
          ))}
          <Chip active={categoryId === null} onClick={() => setCategoryId(null)}>
            Geen
          </Chip>
        </div>
      </div>

      <details>
        <summary className="me-summary">
          <span className="bubble text-accent" aria-hidden="true">
            {shownIcon ? <Icon name={shownIcon} size={20} /> : <Planet color={liveCat?.color ?? DEFAULT_MOMENT_COLOR} size={10} />}
          </span>
          <span className="flex-1 font-medium">{icon === NO_ICON ? "Geen icoon" : "Icoon kiezen"}</span>
          <Icon name="caret-down" size={18} className="me-caret text-text2" />
        </summary>
        <div className="mt-2 flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            {liveCat ? (
              <Chip active={icon === null} onClick={() => setIcon(null)}>
                <Icon name={liveCat.icon} size={16} />
                Icoon van {liveCat.name}
              </Chip>
            ) : null}
            <Chip active={icon === NO_ICON || (icon === null && !liveCat)} onClick={() => setIcon(NO_ICON)}>
              <Planet color={liveCat?.color ?? DEFAULT_MOMENT_COLOR} size={10} />
              Geen icoon
            </Chip>
          </div>
          <IconPicker value={icon} onChange={setIcon} color={cat?.color} />
        </div>
      </details>

      <section aria-label="Voorbereiding" className="flex flex-col gap-2">
        <div className="flex items-center pl-1.5">
          <span className="label">Voorbereiding</span>
          <Button
            size="sm"
            variant="ghost"
            icon="plus"
            className="ml-auto"
            onClick={() => setPrep((p) => [...p, { id: newId("prep"), title: "", offsetMin: 30, remind: true }])}
          >
            Stap
          </Button>
        </div>
        {prep.length === 0 ? <p className="m-0 pl-1.5 text-sm text-text3">Bijv. ‘Sportkleding klaarleggen’ een uur ervoor, met herinnering.</p> : null}
        {prep
          .slice()
          .sort((a, b) => b.offsetMin - a.offsetMin)
          .map((s) => (
            <div key={s.id} className="inset me-step">
              <input className="input flex-1 min-w-40" value={s.title} onChange={(e) => updateStep(s.id, { title: e.target.value })} placeholder="Stap" aria-label="Stap" />
              <select className="input w-auto flex-1" value={s.offsetMin} onChange={(e) => updateStep(s.id, { offsetMin: Number(e.target.value) })} aria-label="Wanneer">
                {PREP_OFFSETS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="plan-bell"
                aria-pressed={s.remind}
                aria-label={s.remind ? "Herinnering aan" : "Herinnering uit"}
                title={s.remind ? "Herinnering aan" : "Herinnering uit"}
                onClick={() => updateStep(s.id, { remind: !s.remind })}
              >
                <Icon name={s.remind ? "bell-ringing" : "bell-slash"} size={18} />
              </button>
              <IconButton icon="x" label="Stap verwijderen" onClick={() => setPrep((p) => p.filter((x) => x.id !== s.id))} />
            </div>
          ))}
      </section>

      <SwitchRow icon="bell" title="Herinnering bij de start" checked={remindAtStart} onChange={setRemindAtStart} />

      <Field label="Notities">
        <textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Adres, wat mee te nemen…" />
      </Field>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" className="flex-1" disabled={!valid}>
          {moment ? "Bewaren" : "Toevoegen"}
        </Button>
        {moment ? (
          confirmDelete ? (
            <Button
              variant="danger"
              className="ml-auto"
              onClick={() => {
                actions.deleteMoment(moment.id);
                onClose();
              }}
            >
              {moment.kind === "routine" ? "Ja, elke week verwijderen" : "Ja, verwijderen"}
            </Button>
          ) : (
            <Button variant="ghost" icon="trash" className="ml-auto" onClick={() => setConfirmDelete(true)}>
              Verwijderen
            </Button>
          )
        ) : null}
      </div>
    </form>
  );
}
