"use client";
import { useMemo, useState } from "react";
import { dateKey, hhmmOf, relativeDay } from "@/domain/dates";
import { isLive } from "@/domain/goals";
import { NOTE_MAX } from "@/domain/notes";
import type { Note } from "@/domain/types";
import { native } from "@/native/bridge";
import { actions } from "@/store/actions";
import { useDb, useToday } from "@/store/hooks";
import { Button, Chip, Empty, Icon, IconButton } from "@/ui/kit";
import { NoteComposer } from "@/ui/notes/NoteComposer";
import { Panel } from "@/ui/shell/Panel";
import { TaskSheet } from "@/ui/tasks/TaskSheet";

const PAGE = 30;
type Filter = "open" | "alle";

const SOURCE_ICON: Record<string, string> = { voice: "microphone", tep: "devices" };
const SOURCE_LABEL: Record<string, string> = { voice: "ingesproken", tep: "via Tep" };

/** Notities: loose notes with date and time; one tap turns one into a task. */
export function Notities({ companion }: { companion?: boolean }) {
  const db = useDb();
  const today = useToday();
  const [filter, setFilter] = useState<Filter>("open");
  const [limit, setLimit] = useState(PAGE);
  const [openTask, setOpenTask] = useState<string | null>(null);

  const all = useMemo(
    () => Object.values(db.notes).filter((n) => isLive(n) && typeof n.text === "string").sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
    [db.notes],
  );
  const liveTask = (n: Note) => (n.taskId && db.tasks[n.taskId] && !db.tasks[n.taskId].deletedAt ? db.tasks[n.taskId] : null);
  const open = all.filter((n) => !liveTask(n));
  const shown = (filter === "open" ? open : all).slice(0, limit);
  const total = filter === "open" ? open.length : all.length;

  return (
    <Panel title="Notities" companion={companion} sub={open.length ? `${open.length} ${open.length === 1 ? "notitie" : "notities"}` : "Snel iets vastleggen"}>
      <NoteComposer />
      {all.length ? (
        <div className="flex gap-2" role="group" aria-label="Filter">
          <Chip active={filter === "open"} count={open.length} onClick={() => setFilter("open")}>
            Notities
          </Chip>
          <Chip active={filter === "alle"} count={all.length} onClick={() => setFilter("alle")}>
            Alles, ook taken
          </Chip>
        </div>
      ) : null}
      {shown.length ? (
        <ul className="note-list">
          {shown.map((n) => (
            <NoteItem key={n.id} note={n} today={today} task={liveTask(n)} onOpenTask={setOpenTask} />
          ))}
        </ul>
      ) : all.length ? (
        <p className="m-0 text-sm text-text2">Alle notities zijn al taken geworden.</p>
      ) : (
        <Empty icon="note" title="Nog geen notities" text="Typ of spreek een gedachte in. Met één tik maak je er later een taak van." />
      )}
      {total > shown.length ? (
        <Button variant="ghost" icon="caret-down" onClick={() => setLimit((l) => l + PAGE)}>
          Toon meer ({total - shown.length})
        </Button>
      ) : null}
      <TaskSheet taskId={openTask} onClose={() => setOpenTask(null)} />
    </Panel>
  );
}

function NoteItem({ note, today, task, onOpenTask }: { note: Note; today: string; task: { id: string; title: string; doneAt: string | null } | null; onOpenTask: (id: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.text);
  const at = Date.parse(note.createdAt);
  const day = Number.isFinite(at) ? relativeDay(dateKey(new Date(at)), today) : "";
  const time = Number.isFinite(at) ? hhmmOf(at) : "";
  const src = SOURCE_ICON[note.source];

  if (editing) {
    return (
      <li className="card note-item">
        <textarea className="input" value={draft} maxLength={NOTE_MAX} autoFocus rows={Math.min(10, Math.max(3, draft.split("\n").length + 1))} onChange={(e) => setDraft(e.target.value)} aria-label="Notitie bewerken" />
        <div className="note-actions">
          <Button
            variant="primary"
            icon="check"
            disabled={!draft.trim()}
            onClick={() => {
              actions.updateNote(note.id, draft);
              setEditing(false);
            }}
          >
            Bewaar
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setDraft(note.text);
              setEditing(false);
            }}
          >
            Annuleer
          </Button>
        </div>
      </li>
    );
  }

  return (
    <li className="card note-item" data-task={task ? "true" : undefined}>
      <p className="note-meta">
        <span>{day.charAt(0).toLocaleUpperCase("nl") + day.slice(1)}</span>
        <span aria-hidden="true">·</span>
        <span className="tnum">{time}</span>
        {src ? (
          <span className="inline-flex items-center gap-1">
            <Icon name={src} size={14} />
            {SOURCE_LABEL[note.source]}
          </span>
        ) : null}
      </p>
      <p className="note-text">{note.text}</p>
      <div className="note-item-actions">
        {task ? (
          <button type="button" className="chip note-task-chip" onClick={() => onOpenTask(task.id)}>
            <Icon name={task.doneAt ? "check-circle" : "check-square"} size={16} />
            <span className="truncate">{task.doneAt ? "Taak afgerond" : `Taak: ${task.title}`}</span>
          </button>
        ) : (
          <Button
            size="sm"
            variant="tonal"
            icon="check-square"
            onClick={() => {
              if (actions.noteToTask(note.id)) native.haptic("tick");
            }}
          >
            Maak taak
          </Button>
        )}
        <span className="ml-auto flex items-center gap-1">
          <IconButton icon="pencil-simple" label="Bewerk notitie" onClick={() => {
            setDraft(note.text);
            setEditing(true);
          }} />
          <IconButton icon="trash" label="Verwijder notitie" onClick={() => actions.deleteNote(note.id)} />
        </span>
      </div>
    </li>
  );
}
