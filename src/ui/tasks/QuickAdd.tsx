"use client";
import { useId, useMemo, useRef, useState } from "react";
import { durationLabel } from "@/domain/dates";
import { dueChipLabel, parseQuickAdd, type ParseResult } from "@/domain/parse";
import { recurrenceLabel } from "@/domain/tasks";
import type { SmartListId, TaskList } from "@/domain/types";
import { native } from "@/native/bridge";
import { actions } from "@/store/actions";
import { useDb, useToday } from "@/store/hooks";
import { sortedLists } from "@/store/selectors";
import { Button, cx, Icon, Planet, Tag } from "@/ui/kit";
import { useVoice } from "@/ui/voice";

export type PreviewChip = { key: string; icon: string; label: string; tone?: "warn"; /** List colour: shown as a planet dot instead of the icon. */ dot?: string };

export function previewChips(p: ParseResult, today: string, lists: TaskList[]): PreviewChip[] {
  const chips: PreviewChip[] = [];
  if (p.kind === "moment") chips.push({ key: "kind", icon: "calendar-plus", label: "Afspraak" });
  if (p.someday) chips.push({ key: "due", icon: "planet", label: "Ooit" });
  else if (p.due) chips.push({ key: "due", icon: "calendar-dots", label: dueChipLabel(p.due, today) });
  if (p.dueTime) chips.push({ key: "time", icon: "clock", label: p.endTime ? `${p.dueTime}–${p.endTime}` : p.dueTime });
  const list = p.listId ? lists.find((l) => l.id === p.listId) : null;
  if (list) chips.push({ key: "list", icon: list.icon, label: list.name, dot: list.color ?? "var(--accent)" });
  else if (p.unknownList) chips.push({ key: "list", icon: "list-plus", label: `Nieuwe lijst “${p.unknownList}”` });
  if (p.priority === 1) chips.push({ key: "prio", icon: "flag", label: "Hoog" });
  if (p.priority === 3) chips.push({ key: "prio", icon: "flag", label: "Laag" });
  if (p.estimateMin) chips.push({ key: "est", icon: "hourglass-medium", label: durationLabel(p.estimateMin) });
  const rec = recurrenceLabel(p.recurrence);
  if (rec) chips.push({ key: "rec", icon: "repeat", label: rec[0].toUpperCase() + rec.slice(1) });
  return chips;
}

/**
 * Natural-language quick add (SPEC §5.13): a pill input with a 52px mic in a dotted orbit,
 * a live preview of what Orbit understood, and a full-width "Toevoegen" once there is text.
 */
export function QuickAdd({
  listId,
  smart,
  shopping,
  autoFocus,
  className,
}: {
  listId?: string | null;
  smart?: SmartListId | null;
  shopping?: boolean;
  autoFocus?: boolean;
  className?: string;
}) {
  const db = useDb();
  const today = useToday();
  const [text, setText] = useState("");
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  /** The text came (partly) from the microphone: a note made of it is marked "ingesproken". */
  const said = useRef(false);
  const voice = useVoice(shopping ? "Wat moet er op de lijst?" : "Wat moet er gebeuren?");
  const lists = useMemo(() => sortedLists(db), [db]);

  const preview = useMemo(() => {
    const raw = text.trim();
    if (!raw || shopping) return null;
    const now = new Date();
    return parseQuickAdd(raw, { today, nowMin: now.getHours() * 60 + now.getMinutes(), lists });
  }, [text, today, lists, shopping]);
  const chips = preview ? previewChips(preview, today, lists) : [];

  const submit = () => {
    const res = actions.quickAdd(text, { listId: listId ?? null, smart: smart ?? null });
    if (res) {
      native.haptic("tick");
      setText("");
      said.current = false;
      inputRef.current?.focus();
    }
  };

  const speak = async () => {
    if (voice.listening) return voice.stop();
    const heard = await voice.listen();
    if (heard) {
      said.current = true;
      setText((t) => (t.trim() ? `${t.trim()} ${heard}` : heard));
      inputRef.current?.focus();
    }
  };

  const placeholder = shopping ? "Bijv. melk, eieren en brood" : "Typ gewoon, bijv. ‘morgen 9:00 tandarts #privé’";
  const shown = voice.listening && voice.interim ? voice.interim : text;
  return (
    <form
      className={cx("card quick-add", className)}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label className="quick-label" htmlFor={inputId}>
        {shopping ? "Nieuw item" : "Nieuwe taak"}
      </label>
      <div className="quick-row">
        <input
          id={inputId}
          ref={inputRef}
          value={shown}
          onChange={(e) => setText(e.target.value)}
          placeholder={voice.listening ? "Luistert…" : placeholder}
          autoFocus={autoFocus}
          autoComplete="off"
          enterKeyHint="done"
          className="input quick-input"
        />
        {voice.available ? (
          <button
            type="button"
            className="quick-mic"
            aria-label="Inspreken"
            title={voice.listening ? "Stop met inspreken" : "Inspreken"}
            aria-pressed={voice.listening}
            onClick={() => void speak()}
          >
            <Icon name="microphone" size={22} />
          </button>
        ) : null}
      </div>
      {voice.listening ? <p className="quick-note">Luistert… tik nog eens op de microfoon om te stoppen.</p> : null}
      {voice.error ? <p className="quick-note text-warning">{voice.error}</p> : null}
      {chips.length ? (
        <div className="quick-chips">
          {chips.map((c) => (
            <Tag key={c.key} icon={c.dot ? null : c.icon} className="quick-chip">
              {c.dot ? <Planet color={c.dot} size={10} /> : null}
              {c.label}
            </Tag>
          ))}
        </div>
      ) : null}
      {text.trim() ? (
        shopping ? (
          <Button type="submit" variant="primary" icon="plus" block>
            Toevoegen
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button type="submit" variant="primary" icon="plus" className="flex-1">
              Toevoegen
            </Button>
            <Button
              variant="tonal"
              icon="note"
              title="Bewaar als losse notitie"
              onClick={() => {
                if (actions.addNote(text, said.current ? "voice" : "typed")) {
                  native.haptic("tick");
                  setText("");
                  said.current = false;
                }
              }}
            >
              Notitie
            </Button>
          </div>
        )
      ) : null}
    </form>
  );
}
