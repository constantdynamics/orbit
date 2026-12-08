"use client";
import { useMemo, useState, type CSSProperties } from "react";
import { findOccurrence, parseOccurrenceKey, prepEntries } from "@/domain/agenda";
import { DAY_SHORT, formatLong, hhmmOf } from "@/domain/dates";
import type { Occurrence } from "@/domain/types";
import { native } from "@/native/bridge";
import { actions } from "@/store/actions";
import { useDb, useSettings } from "@/store/hooks";
import { Button, Check, Field, Icon, Planet, Sheet } from "@/ui/kit";
import { MomentEditor } from "./MomentEditor";

/** One concrete occurrence: preparation checklist and "alleen deze keer" changes. */
export function OccurrenceSheet({ occKey, onClose }: { occKey: string | null; onClose: () => void }) {
  const db = useDb();
  const [editMoment, setEditMoment] = useState<string | null>(null);
  const occ = useMemo(() => (occKey ? findOccurrence(db, occKey) : null), [db, occKey]);
  const ref = occKey ? parseOccurrenceKey(occKey) : null;
  const moment = ref ? db.moments[ref.momentId] : undefined;
  const skipped = !!(ref && !occ && moment && !moment.deletedAt);

  return (
    <>
      <Sheet open={!!occKey && !editMoment && (!!occ || skipped)} onClose={onClose} title={occ?.title ?? moment?.title ?? "Blok"}>
        {occ ? (
          <Details occ={occ} onEdit={() => setEditMoment(occ.momentId)} onClose={onClose} />
        ) : skipped && occKey ? (
          <div className="flex flex-col gap-4">
            <p className="m-0 text-text2">Deze keer overgeslagen ({formatLong(ref!.date)}).</p>
            <Button
              variant="primary"
              icon="arrow-counter-clockwise"
              onClick={() => {
                actions.resetOccurrence(occKey);
                onClose();
              }}
            >
              Toch laten doorgaan
            </Button>
          </div>
        ) : null}
      </Sheet>
      <MomentEditor
        open={!!editMoment}
        momentId={editMoment}
        onClose={() => {
          setEditMoment(null);
          onClose();
        }}
      />
    </>
  );
}

function Details({ occ, onEdit, onClose }: { occ: Occurrence; onEdit: () => void; onClose: () => void }) {
  const db = useDb();
  const settings = useSettings();
  const [moving, setMoving] = useState(false);
  const [start, setStart] = useState(occ.start);
  const [end, setEnd] = useState(occ.end);
  const [date, setDate] = useState(occ.date);
  const moment = db.moments[occ.momentId];
  const cat = occ.categoryId ? db.categories[occ.categoryId] : null;
  const entries = prepEntries(occ);
  const routine = moment?.kind === "routine";
  const days = routine ? moment.weekdays.map((d) => DAY_SHORT[d]).join(", ") : null;
  const durationMin = Math.max(5, Math.round((occ.endMs - occ.startMs) / 60_000));

  const longDate = formatLong(occ.date);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start gap-3.5">
        <span className="plan-tile" style={{ ["--cat" as string]: occ.color } as CSSProperties} aria-hidden="true">
          {occ.icon ? <Icon name={occ.icon} size={24} /> : <Planet color={occ.color} size={12} />}
        </span>
        <div className="min-w-0 flex flex-col gap-0.5">
          <p className="m-0 text-base font-semibold">{longDate.charAt(0).toUpperCase() + longDate.slice(1)}</p>
          <p className="m-0 text-text2 tnum">{occ.allDay ? "Hele dag" : `${occ.start}–${occ.end}`}</p>
          <p className="m-0 mt-1 text-[0.8125rem] text-text2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1.5">
              <Icon name={routine ? "arrows-clockwise" : "calendar-dots"} size={14} />
              {routine ? `Vast · elke ${days}` : "Los · op datum"}
            </span>
            {cat && !cat.deletedAt ? (
              <span className="inline-flex items-center gap-1.5">
                <Planet color={cat.color} size={8} />
                {cat.name}
              </span>
            ) : null}
            {occ.changed ? (
              <span className="inline-flex items-center gap-1.5 text-warning">
                <Icon name="calendar-x" size={14} />
                Deze week aangepast
              </span>
            ) : null}
          </p>
        </div>
      </div>

      {entries.length ? (
        <section aria-label="Voorbereiding">
          <h3 className="label mb-1 tnum">
            Voorbereiding · {entries.filter((e) => e.done).length} van {entries.length} klaar
          </h3>
          <ul className="m-0 p-0 list-none">
            {entries.map((e) => (
              <li key={e.step.id} className="plan-step">
                <Check
                  checked={e.done}
                  onToggle={() => {
                    if (!e.done) native.haptic("success");
                    actions.togglePrep(occ.key, e.step.id);
                  }}
                  label={`${e.step.title}: ${e.done ? "niet gedaan" : "gedaan"}`}
                />
                <span className="plan-step-time tnum">{hhmmOf(e.atMs)}</span>
                <span className={e.done ? "flex-1 min-w-0 line-through text-text3" : "flex-1 min-w-0"}>{e.step.title}</span>
                <Icon name={e.step.remind ? "bell-ringing" : "bell-slash"} size={18} className={e.step.remind ? "text-accent mr-3" : "text-text3 mr-3"} label={e.step.remind ? "Herinnering aan" : "Herinnering uit"} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {occ.notes ? <p className="m-0 text-text2 whitespace-pre-line">{occ.notes}</p> : null}

      {moving ? (
        <section aria-label="Alleen deze keer verplaatsen" className="inset occ-move flex flex-col gap-3">
          <p className="m-0 text-[0.9375rem] font-semibold">{routine ? "Alleen deze keer anders" : "Verplaatsen"}</p>
          <Field label="Datum">
            <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Van">
              <input type="time" className="input" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="Tot">
              <input type="time" className="input" value={end} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          </div>
          <div className="flex gap-2">
            <Button
              variant="primary"
              className="flex-1"
              onClick={() => {
                actions.editOccurrence(occ.key, { start, end, ...(date !== occ.date ? { date } : {}) }, "this");
                onClose();
              }}
            >
              Bewaren
            </Button>
            <Button variant="ghost" onClick={() => setMoving(false)}>
              Annuleren
            </Button>
          </div>
        </section>
      ) : null}

      <div className="occ-actions">
        {!occ.allDay && occ.endMs > Date.now() ? (
          <Button
            variant="primary"
            icon="play"
            onClick={() => {
              actions.startTimer({ label: occ.title, minutes: Math.min(durationMin, Math.max(5, Math.round((occ.endMs - Math.max(Date.now(), occ.startMs)) / 60_000))) || settings.focusMinutes, occurrenceKey: occ.key, icon: occ.icon ?? "timer" });
              onClose();
            }}
          >
            Start timer
          </Button>
        ) : null}
        {!moving ? (
          <Button variant="secondary" icon="clock" onClick={() => setMoving(true)}>
            {routine ? "Deze keer anders" : "Verplaatsen"}
          </Button>
        ) : null}
        {routine ? (
          occ.changed ? (
            <Button
              variant="secondary"
              icon="arrow-counter-clockwise"
              onClick={() => {
                actions.resetOccurrence(occ.key);
                onClose();
              }}
            >
              Terug naar vaste week
            </Button>
          ) : (
            <Button
              variant="secondary"
              icon="calendar-x"
              onClick={() => {
                actions.skipOccurrence(occ.key);
                onClose();
              }}
            >
              Deze keer niet
            </Button>
          )
        ) : null}
        <Button variant="ghost" icon="pencil-simple" onClick={onEdit}>
          {routine ? "Vast blok bewerken" : "Bewerken"}
        </Button>
      </div>
    </div>
  );
}
