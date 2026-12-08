// Notities: turning a note into a task, and checking a tidy suggestion. Pure.
import { isDateKey, isHHMM } from "./dates";
import { parseQuickAdd, type ParseContext } from "./parse";
import type { DateKey, HHMM, ID, Note, NoteSource, Priority, Recurrence } from "./types";

export const NOTE_MAX = 4000;
const TITLE_MAX = 100;

export type NoteTask = {
  title: string;
  notes: string;
  due: DateKey | null;
  dueTime: HHMM | null;
  priority: Priority | null;
  listId: ID | null;
  estimateMin: number | null;
  recurrence: Recurrence | null;
};

const SOURCES: NoteSource[] = ["typed", "voice", "tep"];
export const noteSource = (s: unknown): NoteSource => (SOURCES.includes(s as NoteSource) ? (s as NoteSource) : "typed");

/** Clip at a word boundary with an ellipsis. */
function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

/**
 * The task a note becomes ("Maak taak"): a short first line is read like the quick-add bar
 * ("morgen 14:00 tandarts bellen !1 #werk"), the other lines become the task's notes.
 * A long first line is prose, not a command: its first sentence becomes the title (no date
 * is guessed from it) and the whole text goes into the notes.
 */
export function noteToTask(text: string, ctx: ParseContext): NoteTask | null {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const firstIdx = lines.findIndex((l) => l.trim());
  if (firstIdx < 0) return null;
  const first = lines[firstIdx].trim();
  const rest = lines.slice(firstIdx + 1).join("\n").trim();
  const none = { due: null, dueTime: null, priority: null, listId: null, estimateMin: null, recurrence: null };
  if (first.length > TITLE_MAX) {
    const sentence = /^(.{8,}?[.!?])\s/.exec(first)?.[1];
    const title = sentence && sentence.length <= TITLE_MAX ? sentence : clip(first, TITLE_MAX);
    return { title, notes: [first, rest].filter(Boolean).join("\n"), ...none };
  }
  const p = parseQuickAdd(first, ctx);
  const title = p.title.trim();
  if (!title) return { title: first, notes: rest, ...none };
  return {
    title,
    notes: rest,
    due: p.due,
    dueTime: p.due ? p.dueTime : null,
    priority: p.priority,
    listId: p.listId,
    estimateMin: p.estimateMin,
    recurrence: p.recurrence,
  };
}

/** A note is still a note while it has not become a task. */
export const isOpenNote = (n: Pick<Note, "taskId" | "deletedAt">) => !n.deletedAt && !n.taskId;

// ---- Opruimen (the orbit-tidy function's answer) --------------------------------

export type TidyKind = "note" | "task" | "appointment";
export type TidySuggestion = {
  /** The text with punctuation and sentences tidied; same meaning, same language. */
  text: string;
  kind: TidyKind;
  title: string | null;
  date: DateKey | null;
  time: HHMM | null;
  endTime: HHMM | null;
};

/**
 * Validate the server's answer: anything malformed is dropped field by field (a bad date
 * becomes null, an appointment without date/time falls back to a task or note).
 */
export function parseTidy(raw: unknown): TidySuggestion | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const text = typeof r.text === "string" ? r.text.trim().slice(0, NOTE_MAX) : "";
  if (!text) return null;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const title = str(r.title)?.slice(0, 200) ?? null;
  const date = isDateKey(r.date) ? r.date : null;
  const time = isHHMM(r.time) ? r.time : null;
  const endTime = isHHMM(r.endTime) && time ? r.endTime : null;
  let kind: TidyKind = r.kind === "task" || r.kind === "appointment" ? r.kind : "note";
  if (kind === "appointment" && (!date || !time)) kind = title ? "task" : "note";
  if (kind === "task" && !title) kind = "note";
  return { text, kind, title, date, time: date ? time : null, endTime: date ? endTime : null };
}
