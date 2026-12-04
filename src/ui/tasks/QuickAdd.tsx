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
import { Button, cx, Icon, IconButton, Tag } from "@/ui/kit";
import { useVoice } from "@/ui/voice";

export type PreviewChip = { key: string; icon: string; label: string; tone?: "warn" };

export function previewChips(p: ParseResult, today: string, lists: TaskList[]): PreviewChip[] {
  const chips: PreviewChip[] = [];
  if (p.kind === "moment") chips.push({ key: "kind", icon: "calendar-plus", label: "Afspraak" });
  if (p.someday) chips.push({ key: "due", icon: "planet", label: "Ooit" });
  else if (p.due) chips.push({ key: "due", icon: "calendar-dots", label: dueChipLabel(p.due, today) });
  if (p.dueTime) chips.push({ key: "time", icon: "clock", label: p.endTime ? `${p.dueTime}–${p.endTime}` : p.dueTime });
  const list = p.listId ? lists.find((l) => l.id === p.listId) : null;
  if (list) chips.push({ key: "list", icon: list.icon, label: list.name });
  else if (p.unknownList) chips.push({ key: "list", icon: "list-plus", label: `Nieuwe lijst “${p.unknownList}”` });
  if (p.priority === 1) chips.push({ key: "prio", icon: "flag", label: "Hoog" });
  if (p.priority === 3) chips.push({ key: "prio", icon: "flag", label: "Laag" });
  if (p.estimateMin) chips.push({ key: "est", icon: "hourglass-medium", label: durationLabel(p.estimateMin) });
  const rec = recurrenceLabel(p.recurrence);
  if (rec) chips.push({ key: "rec", icon: "repeat", label: rec[0].toUpperCase() + rec.slice(1) });
  return chips;
}

/** Natural-language quick add with live preview of what Orbit understood. */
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
      inputRef.current?.focus();
    }
  };

  const speak = async () => {
    if (voice.listening) return voice.stop();
    const said = await voice.listen();
    if (said) {
      setText((t) => (t.trim() ? `${t.trim()} ${said}` : said));
      inputRef.current?.focus();
    }
  };

  const placeholder = shopping ? "Bijv. melk, eieren en brood" : "Typ gewoon, bijv. ‘morgen 9:00 tandarts #privé’";
  return (
    <form
      className={cx("card", className)}
      style={{ padding: 12 }}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex items-center gap-2">
        <label className="sr-only" htmlFor={inputId}>
          {shopping ? "Nieuw item" : "Nieuwe taak"}
        </label>
        <span className="grid place-items-center w-9 h-9 text-accent" aria-hidden="true">
          <Icon name="plus" size={22} />
        </span>
        <input
          id={inputId}
          ref={inputRef}
          value={voice.listening && voice.interim ? voice.interim : text}
          onChange={(e) => setText(e.target.value)}
          placeholder={voice.listening ? "Luisteren…" : placeholder}
          autoFocus={autoFocus}
          autoComplete="off"
          enterKeyHint="done"
          className="flex-1 min-w-0 bg-transparent border-0 outline-none text-base py-2.5"
        />
        {voice.available ? (
          <IconButton
            icon={voice.listening ? "microphone-slash" : "microphone"}
            label={voice.listening ? "Stop met inspreken" : "Inspreken"}
            tonal={voice.listening}
            onClick={() => void speak()}
            className={voice.listening ? "text-accent" : undefined}
          />
        ) : null}
      </div>
      {voice.error ? <p className="m-0 mt-1 px-2 text-sm text-warning">{voice.error}</p> : null}
      {chips.length || text.trim() ? (
        <div className="flex flex-wrap items-center gap-2 mt-2 pl-1">
          {chips.map((c) => (
            <Tag key={c.key} icon={c.icon} className="text-text">
              {c.label}
            </Tag>
          ))}
          <Button type="submit" variant="primary" size="sm" className="ml-auto" disabled={!text.trim()}>
            Toevoegen
          </Button>
        </div>
      ) : null}
    </form>
  );
}
