"use client";
import { useEffect, useId, useRef, useState } from "react";
import { addDays, isDateKey, isHHMM } from "@/domain/dates";
import { NOTE_MAX, type TidyKind, type TidySuggestion } from "@/domain/notes";
import type { NoteSource } from "@/domain/types";
import { savesAsIs, TIDY_HINT, TIDY_MAX, tidyNote, tidyReady } from "@/lib/tidy";
import { native } from "@/native/bridge";
import { actions } from "@/store/actions";
import { useApp, useSettings, useToday } from "@/store/hooks";
import { store } from "@/store/instance";
import { Button, cx, Field, Icon, Segmented } from "@/ui/kit";
import { useVoice } from "@/ui/voice";

const KIND_OPTIONS: { value: TidyKind; label: string }[] = [
  { value: "note", label: "Notitie" },
  { value: "task", label: "Taak" },
  { value: "appointment", label: "Afspraak" },
];
const SAVE_LABEL: Record<TidyKind, string> = { note: "Bewaar notitie", task: "Maak taak", appointment: "Zet in agenda" };
const SAVE_ICON: Record<TidyKind, string> = { note: "note", task: "check-square", appointment: "calendar-plus" };

/**
 * Quick note: type or speak (the transcript lands in the field to check first), then
 * "Bewaar" or "Opruimen". Opruimen sends the text through the Orbit server to Claude,
 * which tidies punctuation and suggests a note, task or appointment; the user edits and
 * confirms. Without the server function/key or a pairing the note is saved as it is.
 */
export function NoteComposer({ autoFocus }: { autoFocus?: boolean }) {
  const settings = useSettings();
  const paired = useApp((s) => s.sync.paired);
  const today = useToday();
  const [text, setText] = useState("");
  const [source, setSource] = useState<NoteSource>("typed");
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [sugg, setSugg] = useState<TidySuggestion | null>(null);
  const [original, setOriginal] = useState("");
  const ctl = useRef<AbortController | null>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const areaId = useId();
  const voice = useVoice("Wat wil je onthouden?");

  useEffect(() => () => ctl.current?.abort(), []);

  const tidyOn = settings.notes.tidy;
  const canTidy = tidyOn && paired;
  const reset = () => {
    setText("");
    setSource("typed");
    setSugg(null);
    setOriginal("");
    setBusy(false);
  };

  const speak = async () => {
    if (voice.listening) return voice.stop();
    setHint(null);
    const said = await voice.listen();
    if (said) {
      setText((t) => (t.trim() ? `${t.trim()} ${said}` : said));
      setSource("voice");
      areaRef.current?.focus();
    }
  };

  const saveAsIs = (raw = text, why?: string) => {
    const note = actions.addNote(raw, source);
    if (!note) return;
    native.haptic("tick");
    reset();
    setHint(why ?? null);
  };

  const tidy = async () => {
    const raw = text.trim();
    if (!raw || busy) return;
    setHint(null);
    if (!tidyReady()) return saveAsIs(raw, TIDY_HINT.unpaired);
    setBusy(true);
    const c = new AbortController();
    ctl.current = c;
    const res = await tidyNote(raw, { signal: c.signal });
    if (ctl.current === c) ctl.current = null;
    setBusy(false);
    if (c.signal.aborted) return; // "Stop": keep the text as it is
    if (res.ok) {
      setOriginal(raw);
      setSugg(res.suggestion);
      return;
    }
    if (savesAsIs(res.error)) return saveAsIs(raw, TIDY_HINT[res.error]);
    setHint(TIDY_HINT[res.error]);
  };

  const confirm = () => {
    if (!sugg) return;
    const saved = actions.saveSuggestion(sugg, source);
    if (!saved) return;
    native.haptic("success");
    if (saved.kind === "note") store.toast("Opgeruimde notitie bewaard", "success");
    reset();
  };

  // ---- Suggestion (after Opruimen) ----
  if (sugg) {
    const patch = (p: Partial<TidySuggestion>) => setSugg({ ...sugg, ...p });
    const needTitle = sugg.kind !== "note" && !sugg.title?.trim();
    const needWhen = sugg.kind === "appointment" && (!isDateKey(sugg.date) || !isHHMM(sugg.time));
    return (
      <section className="card note-composer" aria-label="Voorstel van Claude">
        <p className="note-eyebrow">
          <Icon name="sparkle" size={16} />
          Opgeruimd door Claude · controleer het even
        </p>
        <Field label="Tekst">
          <textarea className="input" value={sugg.text} maxLength={NOTE_MAX} onChange={(e) => patch({ text: e.target.value })} rows={Math.min(8, Math.max(3, sugg.text.split("\n").length + 1))} />
        </Field>
        <Segmented label="Bewaren als" options={KIND_OPTIONS} value={sugg.kind} onChange={(kind) => patch({ kind, title: sugg.title ?? (kind === "note" ? null : sugg.text.split("\n")[0].slice(0, 60)) })} className="w-full" />
        {sugg.kind !== "note" ? (
          <div className="note-fields">
            <Field label="Titel" className="note-title-field">
              <input className="input" value={sugg.title ?? ""} onChange={(e) => patch({ title: e.target.value })} placeholder={sugg.kind === "task" ? "Wat moet er gebeuren?" : "Wat is het?"} />
            </Field>
            <Field label="Datum" hint={sugg.kind === "task" ? "Leeg = zonder datum" : undefined}>
              <input type="date" className="input" value={sugg.date ?? ""} min={addDays(today, -365)} onChange={(e) => patch({ date: e.target.value || null })} />
            </Field>
            <Field label={sugg.kind === "appointment" ? "Begint om" : "Tijd"}>
              <input type="time" className="input" value={sugg.time ?? ""} onChange={(e) => patch({ time: e.target.value || null })} />
            </Field>
            {sugg.kind === "appointment" ? (
              <Field label="Tot" hint="Leeg = een uur">
                <input type="time" className="input" value={sugg.endTime ?? ""} onChange={(e) => patch({ endTime: e.target.value || null })} />
              </Field>
            ) : null}
          </div>
        ) : null}
        {needWhen ? <p className="note-hint text-warning">Een afspraak heeft een datum en begintijd nodig.</p> : null}
        <div className="note-actions">
          <Button variant="primary" icon={SAVE_ICON[sugg.kind]} disabled={needTitle || needWhen || !sugg.text.trim()} onClick={confirm}>
            {SAVE_LABEL[sugg.kind]}
          </Button>
          <Button variant="ghost" icon="note" onClick={() => saveAsIs(original)}>
            Origineel bewaren
          </Button>
          <Button variant="ghost" icon="arrow-left" onClick={() => setSugg(null)}>
            Terug
          </Button>
        </div>
      </section>
    );
  }

  // ---- Typing / speaking ----
  const shown = voice.listening && voice.interim ? (text.trim() ? `${text.trim()} ${voice.interim}` : voice.interim) : text;
  const has = !!text.trim();
  const tidyFirst = canTidy && source === "voice";
  return (
    <form
      className="card note-composer"
      onSubmit={(e) => {
        e.preventDefault();
        if (has) saveAsIs();
      }}
    >
      <label className="quick-label" htmlFor={areaId}>
        Nieuwe notitie
      </label>
      <div className="note-row">
        <textarea
          id={areaId}
          ref={areaRef}
          className="input note-input"
          value={shown}
          maxLength={NOTE_MAX}
          rows={has ? Math.min(8, Math.max(2, text.split("\n").length + 1)) : 2}
          onChange={(e) => {
            setText(e.target.value);
            if (!e.target.value.trim()) setSource("typed");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && has) {
              e.preventDefault();
              saveAsIs();
            }
          }}
          placeholder={voice.listening ? "Luistert…" : "Typ of spreek iets in. Bijv. ‘idee: oma bellen over de verjaardag’"}
          autoFocus={autoFocus}
          readOnly={busy}
        />
        {voice.available ? (
          <button type="button" className="quick-mic" aria-label="Inspreken" title={voice.listening ? "Stop met inspreken" : "Inspreken"} aria-pressed={voice.listening} onClick={() => void speak()}>
            <Icon name="microphone" size={22} />
          </button>
        ) : null}
      </div>
      {voice.listening ? <p className="quick-note">Luistert… tik nog eens op de microfoon om te stoppen.</p> : null}
      {voice.error ? <p className="quick-note text-warning">{voice.error}</p> : null}
      {source === "voice" && has && !voice.listening && !busy ? <p className="quick-note">Klopt het? Pas de tekst gerust aan voor je hem bewaart.</p> : null}
      {has ? (
        <div className="note-actions">
          {tidyFirst ? (
            <>
              <Button variant="primary" icon="sparkle" disabled={busy || text.trim().length > TIDY_MAX} onClick={() => void tidy()}>
                {busy ? "Opruimen…" : "Opruimen"}
              </Button>
              <Button type="submit" variant="secondary" icon="note" disabled={busy}>
                Bewaar zo
              </Button>
            </>
          ) : (
            <>
              <Button type="submit" variant="primary" icon="note" disabled={busy}>
                Bewaar
              </Button>
              {canTidy ? (
                <Button variant="tonal" icon="sparkle" disabled={busy || text.trim().length > TIDY_MAX} onClick={() => void tidy()}>
                  {busy ? "Opruimen…" : "Opruimen"}
                </Button>
              ) : null}
            </>
          )}
          {busy ? (
            <Button variant="ghost" icon="x" onClick={() => ctl.current?.abort()}>
              Stop
            </Button>
          ) : null}
        </div>
      ) : null}
      {hint ? (
        <p className={cx("note-hint", "flex items-start gap-2")} role="status">
          <Icon name="info" size={16} className="shrink-0 mt-0.5" />
          {hint}
        </p>
      ) : null}
      {has && tidyOn ? (
        <p className="note-privacy">
          {paired ? "Opruimen stuurt de tekst via de Orbit-server naar Claude (Anthropic). De Orbit-server bewaart hem niet." : "Opruimen met Claude werkt zodra Orbit gekoppeld is (Meer → Synchroniseren)."}
        </p>
      ) : null}
    </form>
  );
}
