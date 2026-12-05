"use client";
import { useId, useMemo, useState } from "react";
import { addDays } from "@/domain/dates";
import {
  FREE_PERIOD_FALLBACK, MAX_FREE_PERIOD_TITLE, MAX_FREE_PERIODS, normalizeFreeDayPrefs, schoolDataCovers,
} from "@/domain/freedays";
import { newId } from "@/domain/ids";
import type { FreeDayPrefs, FreePeriod, SchoolRegion } from "@/domain/types";
import { useSettings, useToday } from "@/store/hooks";
import { store } from "@/store/instance";
import { Button, Field, Icon, IconButton, Segmented, Sheet, SwitchRow } from "@/ui/kit";
import { freeRangeDates, periodError, upcomingFreeRanges } from "./freeDaysView";

type School = "uit" | SchoolRegion;

/** Look-ahead for the "data runs out" note: today plus the next 60 days. */
const COVER_DAYS = 60;

function save(freeDays: FreeDayPrefs, undo?: string) {
  store.transact((tx) => tx.setSettings({ freeDays }), undo ? { undo } : undefined);
}

/** "Vrije dagen" (DECISIONS 23): feestdagen, schoolvakanties per regio and own free periods. */
export function FreeDaysSection() {
  const settings = useSettings();
  const today = useToday();
  const fd = useMemo(() => normalizeFreeDayPrefs(settings.freeDays), [settings.freeDays]);
  const upcoming = useMemo(() => upcomingFreeRanges(today, fd, 5), [today, fd]);
  const periods = useMemo(() => [...fd.periods].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to)), [fd.periods]);
  const [adding, setAdding] = useState(false);
  const schoolStale = fd.school !== null && !(schoolDataCovers(today) && schoolDataCovers(addDays(today, COVER_DAYS)));

  const remove = (p: FreePeriod) => save({ ...fd, periods: fd.periods.filter((x) => x.id !== p.id) }, "Vrije periode verwijderd");

  return (
    <section aria-labelledby="vrije-dagen" id="sectie-vrije-dagen" className="card meer-card meer-list-card">
      <h2 id="vrije-dagen" className="card-title">
        <Icon name="umbrella" size={22} />
        Vrije dagen
      </h2>
      <p className="m-0 mb-1 font-body text-sm leading-normal text-text2">Op een vrije dag vervalt je vaste week. Losse afspraken blijven staan.</p>

      <div className="divide">
        <SwitchRow
          icon="confetti"
          title="Feestdagen vrij"
          desc="Je vaste week vervalt op officiële feestdagen, ook Goede Vrijdag en Bevrijdingsdag."
          checked={fd.holidays}
          onChange={(v) => save({ ...fd, holidays: v })}
        />
      </div>

      <div className="fd-block">
        <h3 className="label pl-1.5">Schoolvakanties</h3>
        <Segmented<School>
          label="Schoolvakanties"
          className="seg-fill"
          value={fd.school ?? "uit"}
          onChange={(v) => save({ ...fd, school: v === "uit" ? null : v })}
          options={[
            { value: "uit", label: "Uit" },
            { value: "noord", label: "Noord" },
            { value: "midden", label: "Midden" },
            { value: "zuid", label: "Zuid" },
          ]}
        />
        <p className="fd-note">Je vaste week vervalt in de schoolvakanties van je regio.</p>
        {schoolStale ? (
          <p className="fd-note fd-warn">
            <Icon name="info" size={16} className="shrink-0" />
            Schoolvakanties na zomer 2029 nog niet bekend; werk de app bij.
          </p>
        ) : null}
      </div>

      <div className="fd-block">
        <h3 className="label pl-1.5">Komende vrije dagen</h3>
        {upcoming.length ? (
          <ul className="fd-list">
            {upcoming.map((r) => (
              <li key={`${r.from}:${r.name}`} className="fd-item">
                <span className="fd-dates tnum">{freeRangeDates(r)}</span>
                <span aria-hidden="true" className="text-text3">
                  ·
                </span>
                <span className="fd-name">{r.name}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="fd-note">Geen vrije dagen in het komende jaar.</p>
        )}
      </div>

      <div className="fd-block">
        <h3 className="label pl-1.5">Eigen vrije dagen</h3>
        {periods.length ? (
          <ul className="m-0 p-0 list-none divide">
            {periods.map((p) => {
              const name = p.title || FREE_PERIOD_FALLBACK;
              const dates = freeRangeDates(p);
              return (
                <li key={p.id} className="tab-row">
                  <span className="bubble text-accent" aria-hidden="true">
                    <Icon name="suitcase" size={18} />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block truncate font-medium">{name}</span>
                    <span className="block text-sm text-text2 tnum">{dates}</span>
                  </span>
                  <IconButton icon="trash" label={`Verwijder ${p.title ? p.title : `vrije periode ${dates}`}`} onClick={() => remove(p)} />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="fd-note">Nog geen eigen vrije dagen, zoals een vakantie.</p>
        )}
        <div className="pt-1">
          <Button icon="plus" disabled={fd.periods.length >= MAX_FREE_PERIODS} onClick={() => setAdding(true)} aria-haspopup="dialog">
            Vrije periode toevoegen
          </Button>
        </div>
      </div>

      <Sheet open={adding} onClose={() => setAdding(false)} title="Vrije periode">
        {adding ? (
          <PeriodForm
            today={today}
            onCancel={() => setAdding(false)}
            onSave={(p) => {
              const cur = normalizeFreeDayPrefs(store.getState().db.meta.settings.freeDays);
              // Stored data always matches what this card lists (normalize drops anything invalid).
              save(normalizeFreeDayPrefs({ ...cur, periods: [...cur.periods, p] }));
              setAdding(false);
              store.toast("Vrije periode toegevoegd", "success");
            }}
          />
        ) : null}
      </Sheet>
    </section>
  );
}

function PeriodForm({ today, onSave, onCancel }: { today: string; onSave: (p: FreePeriod) => void; onCancel: () => void }) {
  const [title, setTitle] = useState("");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [tried, setTried] = useState(false);
  const errId = useId();
  const error = periodError(from, to);
  // Show a wrong order right away; empty fields only after "Opslaan".
  const shown = error && (tried || (from && to)) ? error : null;

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (error) return;
        onSave({ id: newId("fp"), title: Array.from(title.trim()).slice(0, MAX_FREE_PERIOD_TITLE).join("").trim(), from, to });
      }}
    >
      <Field label="Naam" hint="Mag leeg blijven: dan heet de dag ‘Vrij’.">
        <input className="input" value={title} maxLength={MAX_FREE_PERIOD_TITLE} onChange={(e) => setTitle(e.target.value)} placeholder="Bijv. Vakantie" />
      </Field>
      <div className="fd-dates-row">
        <Field label="Van">
          <input
            className="input"
            type="date"
            value={from}
            required
            onChange={(e) => {
              const v = e.target.value;
              // Moving "Van" past "Tot" drags "Tot" along when it still equals the old start.
              if (to === from && v > to) setTo(v);
              setFrom(v);
            }}
          />
        </Field>
        <Field label="Tot">
          <input
            className="input"
            type="date"
            value={to}
            min={from || undefined}
            required
            aria-invalid={shown ? true : undefined}
            aria-describedby={shown ? errId : undefined}
            onChange={(e) => setTo(e.target.value)}
          />
        </Field>
      </div>
      {shown ? (
        <p id={errId} role="alert" className="fd-error">
          <Icon name="warning-circle" size={18} className="shrink-0" />
          {shown}
        </p>
      ) : null}
      <div className="flex gap-2 justify-end">
        <Button variant="ghost" onClick={onCancel}>
          Annuleren
        </Button>
        <Button type="submit" variant="primary">
          Opslaan
        </Button>
      </div>
    </form>
  );
}
