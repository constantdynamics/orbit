"use client";
import { useId, useMemo, useRef, useState } from "react";
import { todayKey } from "@/domain/dates";
import { isNative, native } from "@/native/bridge";
import { actions } from "@/store/actions";
import { exportBackup, importBackup } from "@/store/backup";
import { useDb } from "@/store/hooks";
import { store } from "@/store/instance";
import { trashItems } from "@/store/selectors";
import { Button, Field, Icon, Sheet } from "@/ui/kit";
import { openWeekLink } from "@/ui/shell/weekLink";

const KIND = { tasks: "Taak", moments: "Activiteit", lists: "Lijst", notes: "Notitie", goals: "Weekdoel", rewards: "Beloning" } as const;

function daysAgo(iso: string): string {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return d <= 0 ? "vandaag" : d === 1 ? "gisteren" : `${d} dagen geleden`;
}

async function download(json: string, fileName: string) {
  if (isNative()) {
    if (await native.shareFile({ fileName, mimeType: "application/json", text: json, title: "Orbit-back-up bewaren" })) return;
    await navigator.clipboard.writeText(json);
    store.toast("Back-up gekopieerd: plak hem in een notitie of mail", "success");
    return;
  }
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  store.toast("Back-up gedownload", "success");
}

export function DataSection() {
  const db = useDb();
  const trash = useMemo(() => trashItems(db), [db]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ name: string; text: string } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const counts = useMemo(() => {
    const live = <T extends { deletedAt: string | null }>(r: Record<string, T>) => Object.values(r).filter((x) => !x.deletedAt).length;
    return { tasks: live(db.tasks), moments: live(db.moments), lists: live(db.lists) };
  }, [db]);

  const doExport = async () => {
    try {
      await download(exportBackup(store.getState().db), `orbit-backup-${todayKey()}.json`);
    } catch {
      store.toast("Exporteren lukte niet", "error");
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      setPending({ name: file.name, text: await file.text() });
    } catch {
      store.toast("Dit bestand kon ik niet lezen", "error");
    }
  };

  const doImport = () => {
    if (!pending) return;
    const r = importBackup(pending.text);
    setPending(null);
    if (r.ok) store.toast(`${r.count} ${r.count === 1 ? "item" : "items"} teruggezet`, "success");
    else store.toast(r.error, "error");
  };

  const shown = showAll ? trash : trash.slice(0, 5);
  const [linkOpen, setLinkOpen] = useState(false);

  return (
    <section aria-labelledby="gegevens" id="sectie-gegevens" className="card meer-card">
      <h2 id="gegevens" className="card-title">
        <Icon name="archive" size={22} />
        Gegevens
      </h2>
      <p className="m-0 font-body text-sm leading-normal text-text2">
        Alles staat op dit apparaat: {counts.tasks} {counts.tasks === 1 ? "taak" : "taken"}, {counts.moments} {counts.moments === 1 ? "activiteit" : "activiteiten"} en {counts.lists}{" "}
        {counts.lists === 1 ? "lijst" : "lijsten"}. Maak af en toe een back-up, of koppel een tweede apparaat.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button icon="download-simple" className="grow" onClick={() => void doExport()}>
          Back-up maken
        </Button>
        <Button variant="tonal" icon="upload-simple" className="grow" onClick={() => fileRef.current?.click()}>
          Back-up terugzetten
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <Button variant="tonal" icon="calendar-plus" className="grow" onClick={() => setLinkOpen(true)}>
          Vaste week uit een link
        </Button>
      </div>
      <WeekLinkSheet open={linkOpen} onClose={() => setLinkOpen(false)} />

      <div className="inset trash-box">
        <p className="m-0 flex items-center gap-2.5 font-semibold">
          <Icon name="trash" size={20} className="text-text2" />
          Prullenbak
          <span className="text-[0.8125rem] font-normal text-text2">· 30 dagen bewaard</span>
        </p>
        {trash.length === 0 ? (
          <p className="m-0 text-sm text-text2">Leeg.</p>
        ) : (
          <ul className="m-0 p-0 list-none divide">
            {shown.map((x) => (
              <li key={`${x.coll}/${x.id}`} className="flex items-center gap-3 min-h-14">
                <span className="flex-1 min-w-0">
                  <span className="block truncate">{x.title || "Zonder titel"}</span>
                  <span className="block text-[0.8125rem] text-text2">
                    {KIND[x.coll]} · verwijderd {daysAgo(x.deletedAt)}
                  </span>
                </span>
                <Button size="sm" variant="ghost" icon="arrow-counter-clockwise" onClick={() => actions.restore(x.coll, x.id)}>
                  Terugzetten
                </Button>
              </li>
            ))}
          </ul>
        )}
        {trash.length > 5 && !showAll ? (
          <Button size="sm" variant="ghost" onClick={() => setShowAll(true)}>
            Toon alle {trash.length}
          </Button>
        ) : null}
      </div>

      <Sheet
        open={!!pending}
        onClose={() => setPending(null)}
        title="Back-up terugzetten?"
        footer={
          <div className="flex gap-2 justify-end">
            <Button variant="ghost" onClick={() => setPending(null)}>
              Annuleren
            </Button>
            <Button variant="primary" onClick={doImport}>
              Terugzetten
            </Button>
          </div>
        }
      >
        <p className="m-0 font-body leading-normal text-text2">
          Alles uit <strong className="text-text">{pending?.name}</strong> wordt toegevoegd. Wat al bestaat, wordt vervangen door de versie uit het bestand, en je instellingen worden ook teruggezet. Dit kun je
          daarna nog ongedaan maken.
        </p>
      </Sheet>
    </section>
  );
}

/**
 * Paste a one-time week link (DECISIONS 22) inside the app. In the Android app this is the way in: a tap on the
 * link in a chat opens the browser, whose storage the app never sees.
 */
function WeekLinkSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState(false);
  const errorId = useId();
  const close = () => {
    setValue("");
    setError(false);
    onClose();
  };
  const submit = () => {
    if (!value.trim()) return;
    if (!openWeekLink(value)) return setError(true);
    close(); // WeekImportSheet (rendered by the shell) takes over
  };
  return (
    <Sheet
      open={open}
      onClose={close}
      title="Vaste week uit een link"
      footer={
        <div className="flex gap-2 justify-end">
          <Button variant="ghost" onClick={close}>
            Annuleren
          </Button>
          <Button variant="primary" onClick={submit} disabled={!value.trim()}>
            Bekijken
          </Button>
        </div>
      }
    >
      <form
        className="flex flex-col gap-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="m-0 font-body text-sm leading-normal text-text2">Kopieer de link die je kreeg en plak hem hier. Je ziet eerst wat er wordt toegevoegd.</p>
        <Field label="Link">
          <input
            className="input"
            style={error ? { borderColor: "var(--danger)" } : undefined}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(false);
            }}
            placeholder="https://…/#/week?d=…"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            inputMode="url"
            enterKeyHint="go"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
          />
        </Field>
        {error ? (
          <p id={errorId} className="m-0 text-sm text-danger" role="alert">
            Dit is geen link voor een vaste week. Kopieer de hele link en probeer het opnieuw.
          </p>
        ) : null}
      </form>
    </Sheet>
  );
}
