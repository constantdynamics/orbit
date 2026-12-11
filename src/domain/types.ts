// ============================================================================
// Orbit v2 — domain types. Single source of truth; pure types, no runtime.
//
// Model in one breath:
//   • Taken (tasks) live in smart lists by date (Vandaag / Binnenkort / Ooit)
//     and optionally in an own list (Werk, Privé, Boodschappen, …).
//   • De agenda is one concept — a Moment — that is either a routine (fixed
//     repeating week, by weekday) or a one-off on a date. Exceptions change or
//     skip one occurrence of a routine. Every moment can carry prep steps that
//     fire reminders before it starts.
//   • A DayPlan is the morning proposal that fills free time with tasks.
//   • Notities are loose notes (typed, spoken or written by Tep); one tap makes a task.
//   • Weekdoelen: goals per ISO week, a closed week (WeekResult) banks points
//     in the spaarpot; beloningen (rewards) are bought from it (purchases).
//   • Everything synced is a Doc (id + updatedAt + optional deletedAt tombstone).
// ============================================================================

export type ID = string;
/** Local calendar date, "YYYY-MM-DD". Never derived from toISOString() (UTC). */
export type DateKey = string;
/** Local wall-clock time, "HH:MM" (24h). */
export type HHMM = string;
/** Full ISO-8601 timestamp (UTC), for ordering and sync. */
export type ISODateTime = string;
/** 0 = maandag … 6 = zondag. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Every synced record. `deletedAt` set ⇒ tombstone (prullenbak), purged after 30 days. */
export type DocMeta = {
  id: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  deletedAt: ISODateTime | null;
};

/** Phosphor duotone icon name (see domain/icons.ts for the bundled set). */
export type IconName = string;

// ---- Tasks -----------------------------------------------------------------

/** 1 = hoog, 2 = normaal, 3 = laag. null = geen prioriteit gekozen. */
export type Priority = 1 | 2 | 3;
export type Energy = "low" | "medium" | "high";

export type RecurrenceFreq = "daily" | "weekdays" | "weekly" | "monthly";
export type Recurrence = {
  freq: RecurrenceFreq;
  /** every N days/weeks/months (≥1) */
  interval: number;
  /** weekly only: which weekdays; empty ⇒ weekday of the current due date */
  byWeekday?: Weekday[];
};

export type ChecklistItem = { id: ID; title: string; done: boolean };

export type Task = DocMeta & {
  title: string;
  notes: string;
  /** Own list (Werk, Privé, Boodschappen, …). null ⇒ only in the smart lists. */
  listId: ID | null;
  priority: Priority | null;
  /** Planned/due date. null ⇒ "Ooit". */
  due: DateKey | null;
  /** Optional time on the due date. */
  dueTime: HHMM | null;
  estimateMin: number | null;
  energy: Energy | null;
  recurrence: Recurrence | null;
  checklist: ChecklistItem[];
  doneAt: ISODateTime | null;
  /** Manual order inside a list (ascending). */
  order: number;
};

export type ListKind = "tasks" | "shopping";
export type TaskList = DocMeta & {
  name: string;
  icon: IconName;
  /** Hex colour; null ⇒ follow palette accent. */
  color: string | null;
  kind: ListKind;
  order: number;
};

/** Smart lists are derived (not stored). */
export type SmartListId = "vandaag" | "binnenkort" | "ooit";

// ---- Agenda ----------------------------------------------------------------

export type Category = DocMeta & {
  name: string;
  color: string; // hex
  icon: IconName;
  order: number;
};

export type PrepStep = {
  id: ID;
  title: string;
  /** Minutes before the moment starts (0 = at start). */
  offsetMin: number;
  /** Send a reminder notification when this step is due. */
  remind: boolean;
};

type MomentBase = DocMeta & {
  title: string;
  categoryId: ID | null;
  icon: IconName | null;
  /** Hex override; null ⇒ category colour. */
  color: string | null;
  start: HHMM;
  /** end <= start ⇒ ends the next day (e.g. slapen 23:00–07:00). */
  end: HHMM;
  allDay: boolean;
  notes: string;
  prep: PrepStep[];
  /** Reminder at the start time itself. */
  remindAtStart: boolean;
};

/** Fixed repeating week: occurs on the listed weekdays, every week. */
export type RoutineMoment = MomentBase & {
  kind: "routine";
  weekdays: Weekday[];
  /** Optional validity window (inclusive). */
  from: DateKey | null;
  until: DateKey | null;
};

/** One-off appointment on a specific date. */
export type OnceMoment = MomentBase & {
  kind: "once";
  date: DateKey;
};

export type Moment = RoutineMoment | OnceMoment;

/** Changes one occurrence of a routine ("alleen deze week"). */
export type MomentException = DocMeta & {
  momentId: ID;
  /** The original occurrence date this exception applies to. */
  date: DateKey;
  skip: boolean;
  /** Overrides for this occurrence (moving to another date/time is allowed). */
  change: {
    date?: DateKey;
    start?: HHMM;
    end?: HHMM;
    title?: string;
    notes?: string;
  } | null;
};

/** Done-state of prep steps for one occurrence. id = occurrence key. */
export type PrepCheck = DocMeta & {
  /** Step ids that are done. */
  done: ID[];
};

/** A concrete, dated instance of a Moment (derived; never stored). */
export type Occurrence = {
  /** `${momentId}@${originalDate}` — stable across exception moves. */
  key: string;
  momentId: ID;
  kind: Moment["kind"];
  /** The date it actually happens on (after exceptions). */
  date: DateKey;
  originalDate: DateKey;
  title: string;
  icon: IconName | null;
  color: string;
  categoryId: ID | null;
  allDay: boolean;
  start: HHMM;
  end: HHMM;
  /** Epoch ms in local time. */
  startMs: number;
  endMs: number;
  notes: string;
  prep: PrepStep[];
  prepDone: ID[];
  remindAtStart: boolean;
  /** True when an exception changed this occurrence. */
  changed: boolean;
};

// ---- Day plan (morning proposal) ------------------------------------------

export type PlanItemKind = "task" | "focus" | "break";
export type PlanItem = {
  id: ID;
  kind: PlanItemKind;
  taskId: ID | null;
  title: string;
  start: HHMM;
  durationMin: number;
};

export type DayPlan = DocMeta & {
  /** id === date */
  date: DateKey;
  status: "draft" | "accepted" | "dismissed";
  items: PlanItem[];
};

// ---- Timer -----------------------------------------------------------------

/** The one running/paused timer (synced singleton; null = no timer). */
export type TimerState = {
  /** Session id that will be written when the timer ends. */
  sessionId: ID;
  label: string;
  icon: IconName | null;
  taskId: ID | null;
  occurrenceKey: string | null;
  durationMin: number;
  status: "running" | "paused";
  /** Epoch ms when it started (first start). */
  startedMs: number;
  /** Running: epoch ms when it ends. Paused: ignored. */
  endsMs: number;
  /** Paused: ms left. Running: ignored. */
  remainingMs: number;
};

export type Session = DocMeta & {
  label: string;
  taskId: ID | null;
  startedAt: ISODateTime;
  endedAt: ISODateTime;
  /** Minutes actually focused. */
  minutes: number;
  completed: boolean;
};

// ---- Notities -----------------------------------------------------------------

/** Where a note came from. Unknown values (a newer Orbit or Tep) are shown as "typed". */
export type NoteSource = "typed" | "voice" | "tep";

/** A loose note. Its date/time is `createdAt`. */
export type Note = DocMeta & {
  text: string;
  source: NoteSource;
  /** The task made from this note ("Maak taak"); null = still a note. */
  taskId: ID | null;
};

// ---- Weekdoelen ------------------------------------------------------------------

/** ISO week, "YYYY-Www" (e.g. "2026-W50"): the ISO year of the week's Thursday. */
export type WeekKey = string;

/** "check": done or not (target 1). "count": done 0..n of `target` times ("3× sporten"). */
export type GoalKind = "check" | "count";

export type Goal = DocMeta & {
  week: WeekKey;
  title: string;
  kind: GoalKind;
  /** Times to reach (≥ 1; always 1 for "check"). */
  target: number;
  /** Times done so far (≥ 0; may exceed target, the score caps it). */
  done: number;
  /** Points this goal is worth when fully reached (≥ 0). */
  points: number;
  order: number;
};

export type Tier = "geen" | "brons" | "zilver" | "goud";

/** One goal as it stood when its week closed. */
export type WeekGoalResult = { title: string; kind: GoalKind; target: number; done: number; points: number; earned: number };

/**
 * The closed result of one week (id === week). Written ONCE by Orbit when the week is
 * over and never recomputed: later edits to that week's goals do not change it.
 */
export type WeekResult = DocMeta & {
  week: WeekKey;
  /** Points earned, rounded to whole points (partial count goals pro rata). */
  earned: number;
  /** Points possible. */
  total: number;
  /** 0..100, rounded down. */
  percent: number;
  tier: Tier;
  /** The minimum percentage that applied when the week closed. */
  minimum: number;
  /** Points added to the spaarpot: `earned` when percent ≥ minimum, else 0. */
  banked: number;
  goals: WeekGoalResult[];
  closedAt: ISODateTime;
};

/** A beloning ("incentive") that can be bought with points from the spaarpot. */
export type Reward = DocMeta & {
  title: string;
  /** Price in points (≥ 1). */
  cost: number;
  icon: IconName | null;
  order: number;
};

/** A bought reward. The bought moment is `createdAt`; deleting it refunds `cost`. */
export type Purchase = DocMeta & {
  /** The reward it was bought from (null when that reward is gone or it was ad hoc). */
  rewardId: ID | null;
  /** Title and price at the time of buying. */
  title: string;
  cost: number;
};

// ---- Settings ----------------------------------------------------------------

export type TabId =
  | "vandaag" | "week" | "planning" | "taken" | "lijsten"
  | "focus" | "notities" | "doelen" | "instellingen" | "meer";

export type ThemeBase = "ruimte" | "amoled";

export type ThemePrefs = {
  base: ThemeBase;
  /** Palette preset id, or "custom" ⇒ use `custom`. */
  palette: string;
  /** Two own colours (hex) used when palette === "custom". */
  custom: [string, string];
  /** Larger text (accessibility). */
  textScale: 1 | 1.1 | 1.2;
};

/** School-holiday region (Rijksoverheid indeling). */
export type SchoolRegion = "noord" | "midden" | "zuid";

/** An own free period (e.g. a vacation), inclusive. Synced as part of Settings. */
export type FreePeriod = {
  id: ID;
  /** May be empty: the day is then labelled "Vrij". */
  title: string;
  from: DateKey;
  to: DateKey;
};

/** Which days count as free: on a free day the fixed week (routine moments) is skipped. */
export type FreeDayPrefs = {
  /** Dutch public holidays ("Feestdagen vrij"). */
  holidays: boolean;
  /** School holidays of this region; null = off. */
  school: SchoolRegion | null;
  periods: FreePeriod[];
};

export type Settings = {
  /** Bottom tabs, in order. "meer" is always appended last by the shell. */
  tabs: TabId[];
  /** Wide screens: what the side panel shows. */
  sidePanel: TabId | "auto";
  theme: ThemePrefs;
  /** The day window used by the day planner and wind-down. */
  wake: HHMM;
  sleep: HHMM;
  morningPlan: { enabled: boolean; time: HHMM };
  focusMinutes: number;
  breakMinutes: number;
  /** Evening wind-down steps before `sleep` (shown in Planning; reminders optional). */
  winddown: { enabled: boolean; remind: boolean };
  notify: {
    enabled: boolean;
    prep: boolean;
    start: boolean;
    timer: boolean;
    morning: boolean;
  };
  /** Last energy the user picked in Nu (null = infer from time of day). */
  energy: Energy | null;
  /** Vrije dagen: feestdagen, schoolvakanties and own periods skip the fixed week. */
  freeDays: FreeDayPrefs;
  /** Weekdoelen: tier thresholds and the minimum to earn points (percentages 0..100). */
  goals: GoalPrefs;
  /** "Begint over 25 min" for timed tasks and appointments. */
  countdown: CountdownPrefs;
  notes: NotePrefs;
  onboarded: boolean;
};

export type GoalPrefs = { brons: number; zilver: number; goud: number; minimum: number };

export type CountdownPrefs = {
  /** Show the countdown in Vandaag and the task lists. */
  show: boolean;
  /** Start counting down this many minutes before the start. */
  windowMin: number;
  /** A notification `leadMin` minutes before the start (also needs notify.enabled). */
  notify: boolean;
  leadMin: number;
};

export type NotePrefs = {
  /** Offer "Opruimen" (punctuation + a suggestion) through the Orbit server and Claude. */
  tidy: boolean;
};

// ---- Collections & sync ----------------------------------------------------

export type SettingsDoc = DocMeta & Settings;
export type TimerDoc = DocMeta & { timer: TimerState | null };

export type Collections = {
  tasks: Record<ID, Task>;
  lists: Record<ID, TaskList>;
  categories: Record<ID, Category>;
  moments: Record<ID, Moment>;
  exceptions: Record<ID, MomentException>;
  prepChecks: Record<ID, PrepCheck>;
  dayPlans: Record<ID, DayPlan>;
  sessions: Record<ID, Session>;
  notes: Record<ID, Note>;
  goals: Record<ID, Goal>;
  /** Closed weeks, keyed by WeekKey. */
  weeks: Record<WeekKey, WeekResult>;
  rewards: Record<ID, Reward>;
  purchases: Record<ID, Purchase>;
  /** Singletons, keyed by fixed ids "settings" / "timer". */
  meta: { settings: SettingsDoc; timer: TimerDoc };
};

export type CollName = Exclude<keyof Collections, "meta"> | "settings" | "timer";
