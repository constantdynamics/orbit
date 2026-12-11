"use client";
import { store } from "@/store/instance";
import { useApp } from "@/store/hooks";
import { Button, Sheet } from "@/ui/kit";

/** One-time report after the automatic v1 → v2 move. */
export function MigrationNotice() {
  const m = useApp((s) => s.migration);
  if (!m) return null;
  const lines = [
    m.tasks ? `${m.tasks} ${m.tasks === 1 ? "taak" : "taken"}` : null,
    m.moments ? `${m.moments} ${m.moments === 1 ? "vast blok of afspraak" : "vaste blokken en afspraken"}` : null,
    m.categories ? `${m.categories} ${m.categories === 1 ? "categorie" : "categorieën"}` : null,
    m.sessions ? `${m.sessions} focussessies` : null,
  ].filter(Boolean) as string[];
  return (
    <Sheet open onClose={() => store.dismissMigration()} title="Welkom bij Orbit 2" footer={<Button variant="primary" block onClick={() => store.dismissMigration()}>Aan de slag</Button>}>
      <p className="m-0 font-body text-sm leading-normal text-text2">Je gegevens uit de vorige versie staan klaar{lines.length ? ":" : "."}</p>
      {lines.length ? (
        <ul className="mt-2 mb-0 pl-5 list-disc font-body text-sm leading-normal text-text2">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : null}
      {m.droppedHabits ? <p className="mt-3 mb-0 font-body text-sm text-text3">Gewoontes zitten niet meer in Orbit 2 en zijn niet overgenomen.</p> : null}
      {m.reopened ? <p className="mt-2 mb-0 font-body text-sm text-text3">{m.reopened} herhalende {m.reopened === 1 ? "taak staat" : "taken staan"} weer open op de volgende datum.</p> : null}
    </Sheet>
  );
}
