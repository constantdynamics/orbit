"use client";
import { useEffect, useMemo, useState } from "react";
import { DEFAULT_MOMENT_COLOR } from "@/domain/agenda";
import { DAY_NAMES, formatLong, todayKey } from "@/domain/dates";
import type { Category, Collections, Settings, Weekday } from "@/domain/types";
import { decodeWeekPayload, planWeekImport, type WeekImportPlan, type WeekPayload } from "@/domain/weekimport";
import { useDb } from "@/store/hooks";
import { store } from "@/store/instance";
import { Button, Icon, Planet, Sheet } from "@/ui/kit";
import { navigate } from "@/ui/shell/router";
import { cleanWeekHash, clearWeekLink, useWeekLink } from "@/ui/shell/weekLink";
import { keepWelcomeAfterImport } from "@/ui/shell/welcomeGate";

const WEEKDAYS: Weekday[] = [0, 1, 2, 3, 4, 5, 6];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const blocks = (n: number) => (n === 1 ? "1 blok" : `${n} blokken`);

function plan(db: Collections, payload: WeekPayload, nowIso: string, revive: boolean): WeekImportPlan {
  return planWeekImport(db, payload, nowIso, db.meta.settings as Pick<Settings, "freeDays">, { revive, today: todayKey() });
}

/** Apply a plan in one store transaction (one undo), like importBackup. */
function apply(p: WeekImportPlan) {
  store.transact(
    (tx) => {
      for (const c of p.categories) tx.put("categories", c);
      for (const m of p.moments) tx.put("moments", m);
      if (p.settingsPatch) tx.setSettings(p.settingsPatch);
    },
    { undo: "Vaste week toegevoegd" },
  );
}

/**
 * "Vaste week toevoegen?" for a captured `#/week?d=…` link (DECISIONS 22). Rendered once
 * by the shell; shows nothing without a link. Welcome waits until this sheet is closed.
 */
export function WeekImportSheet() {
  const raw = useWeekLink();
  // Next.js restores the original address once while hydrating: take the payload out again.
  useEffect(() => {
    if (raw !== null) cleanWeekHash();
  }, [raw]);
  if (raw === null) return null;
  return <WeekImport key={raw} raw={raw} />;
}

function WeekImport({ raw }: { raw: string }) {
  const db = useDb();
  const decoded = useMemo(() => decodeWeekPayload(raw), [raw]);
  const [nowIso] = useState(() => new Date().toISOString());
  // Blocks deleted earlier (Undo, or removed later) come back only when the user asks for it.
  const [revive, setRevive] = useState(false);
  const p = useMemo(() => (decoded.ok ? plan(db, decoded.payload, nowIso, revive) : null), [db, decoded, nowIso, revive]);
  const close = () => clearWeekLink();

  if (!decoded.ok || !p) {
    return (
      <Sheet
        open
        onClose={close}
        title="Link werkt niet"
        footer={
          <Button variant="primary" className="ml-auto" onClick={close}>
            Sluiten
          </Button>
        }
      >
        <p className="wi-error">
          <Icon name="warning-circle" size={20} className="shrink-0" />
          <span>{decoded.ok ? "Link is ongeldig" : decoded.error}.</span>
        </p>
        <p className="m-0 mt-2 font-body text-sm leading-normal text-text2">Er is niets veranderd. Vraag om een nieuwe link of voeg je vaste week zelf toe bij Week.</p>
      </Sheet>
    );
  }

  const payload = decoded.payload;
  const existing = p.skipped.filter((s) => s.reason === "bestaat al").length;
  const deleted = p.skipped.filter((s) => s.reason === "eerder verwijderd").length;
  const unknown = p.skipped.length - existing - deleted;
  const nothing = p.moments.length === 0 && !p.settingsPatch;

  if (nothing) {
    return (
      <Sheet
        open
        onClose={close}
        title="Vaste week"
        footer={
          deleted ? (
            <div className="flex gap-2 justify-end w-full">
              <Button variant="ghost" onClick={close}>
                Sluiten
              </Button>
              <Button variant="primary" icon="arrow-counter-clockwise" onClick={() => setRevive(true)}>
                Opnieuw toevoegen
              </Button>
            </div>
          ) : (
            <Button variant="primary" className="ml-auto" onClick={close}>
              Sluiten
            </Button>
          )
        }
      >
        <p className="m-0 flex items-start gap-2.5 font-body leading-normal">
          <Icon name={deleted ? "info" : "check-circle"} size={20} className="text-accent shrink-0 mt-0.5" />
          {deleted
            ? `Je hebt ${deleted === p.skipped.length ? "deze week" : blocks(deleted)} eerder verwijderd.`
            : p.skipped.length
              ? "Deze week staat er al in."
              : "Deze link bevat geen blokken."}
        </p>
      </Sheet>
    );
  }

  // Colour per preview line ("09:00–17:00 Werk"): the block colour, else its category colour.
  const catById = new Map<string, Category>(Object.values(db.categories).map((c) => [c.id, c]));
  for (const c of p.categories) catById.set(c.id, c);
  const lineColor = new Map<string, string>();
  for (const m of p.moments) {
    const c = m.categoryId ? catById.get(m.categoryId) : undefined;
    lineColor.set(`${m.start}–${m.end} ${m.title}`, m.color ?? c?.color ?? DEFAULT_MOMENT_COLOR);
  }
  const newCats = p.categories.filter((c) => p.summary.newCats.includes(c.name));
  const changedCats = p.categories.filter((c) => p.summary.changedCats.includes(c.name));
  const school = p.settingsPatch?.freeDays?.school;
  const from = payload.from <= todayKey() ? "vandaag" : formatLong(payload.from);

  const add = () => {
    // Re-plan against the latest data (sync may have brought blocks in meanwhile).
    const db = store.getState().db;
    const fresh = plan(db, payload, new Date().toISOString(), revive);
    keepWelcomeAfterImport(db, db.meta.settings.onboarded); // a fresh device still gets Welcome after this sheet
    if (fresh.moments.length || fresh.settingsPatch) apply(fresh);
    clearWeekLink();
    navigate("/week");
  };

  return (
    <Sheet
      open
      starry
      onClose={close}
      title="Vaste week toevoegen?"
      footer={
        <div className="flex gap-2 justify-end w-full">
          <Button variant="ghost" onClick={close}>
            Annuleren
          </Button>
          <Button variant="primary" icon="plus" onClick={add}>
            Toevoegen
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="m-0 font-body text-sm leading-normal text-text2">
          {p.moments.length ? `${cap(blocks(p.moments.length))} die elke week terugkomen, vanaf ${from}. Op vrije dagen vervallen ze.` : "Alle blokken staan er al in."}
        </p>

        {p.moments.length ? (
          <ul className="wi-days" aria-label="Blokken per dag">
            {WEEKDAYS.filter((d) => p.summary.perDay[d].length).map((d) => (
              <li key={d} className="wi-day">
                <span className="wi-dname">{cap(DAY_NAMES[d])}</span>
                <ul className="wi-lines">
                  {p.summary.perDay[d].map((line, i) => (
                    <li key={`${line}-${i}`} className="wi-line">
                      <Planet color={lineColor.get(line) ?? DEFAULT_MOMENT_COLOR} size={8} />
                      <span className="tnum">{line}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        ) : null}

        {newCats.length || changedCats.length || school !== undefined || existing || deleted || unknown ? (
          <ul className="wi-notes">
            {newCats.length ? (
              <li>
                <Icon name="tag" size={18} className="text-text2 shrink-0" />
                <span>
                  {newCats.length === 1 ? "Nieuwe categorie:" : "Nieuwe categorieën:"}{" "}
                  {newCats.map((c, i) => (
                    <span key={c.id} className="wi-cat">
                      <Planet color={c.color} size={10} />
                      {c.name}
                      {i < newCats.length - 1 ? "," : ""}
                    </span>
                  ))}
                </span>
              </li>
            ) : null}
            {changedCats.length ? (
              <li>
                <Icon name="palette" size={18} className="text-text2 shrink-0" />
                <span>
                  Nieuwe kleur voor{" "}
                  {changedCats.map((c, i) => (
                    <span key={c.id} className="wi-cat">
                      <Planet color={c.color} size={10} />
                      {c.name}
                      {i < changedCats.length - 1 ? "," : ""}
                    </span>
                  ))}
                </span>
              </li>
            ) : null}
            {school !== undefined ? (
              <li>
                <Icon name="umbrella" size={18} className="text-text2 shrink-0" />
                <span>{school ? `Schoolvakanties regio ${school} gaan aan` : "Schoolvakanties gaan uit"}</span>
              </li>
            ) : null}
            {existing ? (
              <li>
                <Icon name="check-circle" size={18} className="text-text2 shrink-0" />
                <span>Al aanwezig: {blocks(existing)}</span>
              </li>
            ) : null}
            {deleted ? (
              <li>
                <Icon name="arrow-counter-clockwise" size={18} className="text-text2 shrink-0" />
                <span className="flex flex-wrap items-center gap-x-2">
                  Eerder verwijderd: {blocks(deleted)}
                  <Button size="sm" variant="ghost" onClick={() => setRevive(true)}>
                    Ook terugzetten
                  </Button>
                </span>
              </li>
            ) : null}
            {unknown ? (
              <li>
                <Icon name="info" size={18} className="text-text2 shrink-0" />
                <span>Overgeslagen: {blocks(unknown)} met een onbekende categorie</span>
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>
    </Sheet>
  );
}
