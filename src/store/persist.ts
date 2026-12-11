// Local persistence: the whole db as one JSON blob (debounced, flushed on
// pagehide), plus the sync outbox. On first run it migrates the v1 blob.
import { addDays, isDateKey, isWeekKey, weekStart } from "@/domain/dates";
import { migrateV1, type MigrationReport } from "@/domain/migrate-v1";
import { DOC_COLLS, emptyCollections, normalizeSettings, SCHEMA_VERSION } from "@/domain/seed";
import type { Collections } from "@/domain/types";
import { nextStamp, type OutboxKey } from "./store";

export const KEYS = {
  db: "orbit:v2:db",
  outbox: "orbit:v2:outbox",
  /** Sync creds {v:2, space, master, cursor, pairedAt, reader} (src/sync/creds.ts). */
  sync: "orbit:v2:sync",
  /** Local-only sync registries: skips, unsynced, tooLarge (src/sync/registries.ts). */
  syncRegistry: "orbit:v2:sync-registry",
  /** Device-local settings: onboarded, notify.enabled (src/store/device.ts). */
  device: "orbit:v2:device",
  /** The last closed week whose overview this device has shown (src/ui/goals/WeekClose.tsx). */
  weekSeen: "orbit:v2:week-seen",
  v1: "orbit:state:v1",
} as const;

const DAY = 86_400_000;
const TOMBSTONE_TTL = 30 * DAY;
const HISTORY_TTL = 60 * DAY;

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

type Stored = { schema: number; db: Collections };

/** Make any stored/remote-shaped db safe to use (missing collections, new settings fields). */
export function normalizeDb(raw: Partial<Collections> | null | undefined): Collections {
  const base = emptyCollections();
  if (!raw || typeof raw !== "object") return base;
  const pick = <K extends keyof Collections>(k: K): Collections[K] =>
    raw[k] && typeof raw[k] === "object" ? (raw[k] as Collections[K]) : base[k];
  const db: Collections = {
    tasks: pick("tasks"),
    lists: { ...base.lists, ...pick("lists") },
    categories: { ...base.categories, ...pick("categories") },
    moments: pick("moments"),
    exceptions: pick("exceptions"),
    prepChecks: pick("prepChecks"),
    dayPlans: pick("dayPlans"),
    sessions: pick("sessions"),
    notes: pick("notes"),
    goals: pick("goals"),
    weeks: pick("weeks"),
    rewards: pick("rewards"),
    purchases: pick("purchases"),
    meta: {
      // The singletons always carry their fixed ids (a doc keyed "settings" with another id could never sync).
      settings: { ...base.meta.settings, ...(raw.meta?.settings ?? {}), ...normalizeSettings(raw.meta?.settings), id: "settings" },
      timer: raw.meta?.timer && typeof raw.meta.timer === "object" ? { ...raw.meta.timer, id: "timer" } : base.meta.timer,
    },
  };
  return db;
}

/** End of calendar day `k` (UTC; the 60-day margin makes the zone irrelevant), or null when `k` is no DateKey. */
const dayEnd = (k: unknown): number | null => (isDateKey(k) ? Date.parse(`${k}T00:00:00.000Z`) + DAY : null);

/**
 * Drop long-dead tombstones (30 days) and old per-day records (60 days), §5.9.
 * A per-day record is old when the DAY it is about ended more than 60 days ago
 * (and it was not edited in those 60 days): a skipped or moved occurrence
 * planned months ahead must survive until well after it happened.
 * Unpaired: they are dropped right away (the outbox means nothing without a
 * space, so it is cleaned too). Paired: they are first replaced by a
 * content-free tombstone {id, createdAt, updatedAt: now, deletedAt, purged}
 * that syncs, so the other devices drop them as well; a purged doc is dropped
 * locally once it is no longer in the outbox. Mutates `outbox`.
 */
export function housekeep(db: Collections, outbox: Set<string>, now = Date.now(), paired = false): Collections {
  const nowIso = new Date(now).toISOString();
  const prune = <T extends { id: string; createdAt: string; deletedAt: string | null; updatedAt: string; purged?: boolean }>(
    coll: string,
    rec: Record<string, T>,
    extra?: (d: T) => boolean,
  ): Record<string, T> => {
    let out: Record<string, T> | null = null;
    const edit = () => (out ??= { ...rec });
    for (const [id, d] of Object.entries(rec)) {
      const key = `${coll}/${id}`;
      if (d.purged) {
        if (paired && outbox.has(key)) continue; // still has to reach the other devices
        delete edit()[id];
        outbox.delete(key);
        continue;
      }
      const dead = !!d.deletedAt && now - Date.parse(d.deletedAt) > TOMBSTONE_TTL;
      if (!dead && !(extra?.(d) ?? false)) continue;
      if (!paired) {
        delete edit()[id];
        outbox.delete(key);
        continue;
      }
      edit()[id] = { id, createdAt: d.createdAt, updatedAt: nextStamp(nowIso, d.updatedAt), deletedAt: d.deletedAt ?? nowIso, purged: true } as unknown as T;
      outbox.add(key);
    }
    return out ?? rec;
  };
  /** `days`: the dates the record is about; none usable ⇒ only its age counts. */
  const oldDay = (d: { updatedAt: string }, days: unknown[]) => {
    if (!(now - Date.parse(d.updatedAt) > HISTORY_TTL)) return false;
    const ends = days.map(dayEnd).filter((x): x is number => x !== null);
    return !ends.length || now - Math.max(...ends) > HISTORY_TTL;
  };
  // Where an occurrence was moved to (prep checks are keyed by the ORIGINAL date: `${momentId}@${date}`).
  const movedTo = new Map<string, unknown>();
  for (const ex of Object.values(db.exceptions)) {
    if (ex && ex.change?.date) movedTo.set(`${ex.momentId}@${ex.date}`, ex.change.date);
  }
  return {
    ...db,
    tasks: prune("tasks", db.tasks),
    lists: prune("lists", db.lists),
    categories: prune("categories", db.categories),
    moments: prune("moments", db.moments),
    exceptions: prune("exceptions", db.exceptions, (d) => oldDay(d, [d.date, d.change?.date])),
    prepChecks: prune("prepChecks", db.prepChecks, (d) => oldDay(d, [d.id.slice(d.id.lastIndexOf("@") + 1), movedTo.get(d.id)])),
    dayPlans: prune("dayPlans", db.dayPlans, (d) => oldDay(d, [d.date ?? d.id])),
    sessions: prune("sessions", db.sessions),
    notes: prune("notes", db.notes),
    // A goal is about the Sunday its week ends on; once that week is closed its WeekResult keeps a copy.
    goals: prune("goals", db.goals, (d) => !!db.weeks[d.week] && oldDay(d, [isWeekKey(d.week) ? addDays(weekStart(d.week), 6) : null])),
    // Closed weeks and purchases make up the spaarpot: only their tombstones go.
    weeks: prune("weeks", db.weeks),
    rewards: prune("rewards", db.rewards),
    purchases: prune("purchases", db.purchases),
  };
}

/** `pruned`: housekeep changed the stored db (the caller should write it back). */
export type BootResult = { db: Collections; outbox: Set<OutboxKey>; migration: MigrationReport | null; fresh: boolean; pruned: boolean };

/** `paired`: whether this device has sync creds (decides how housekeep prunes). */
export function loadLocal(opts: { paired?: boolean; now?: number } = {}): BootResult {
  const outbox = new Set<OutboxKey>(read<OutboxKey[]>(KEYS.outbox) ?? []);
  const stored = read<Stored>(KEYS.db);
  if (stored?.db) {
    const db = normalizeDb(stored.db);
    const before = outbox.size;
    const kept = housekeep(db, outbox, opts.now ?? Date.now(), !!opts.paired);
    const pruned = DOC_COLLS.some((c) => kept[c] !== db[c]) || outbox.size !== before;
    return { db: kept, outbox, migration: null, fresh: false, pruned };
  }
  const v1 = read<unknown>(KEYS.v1);
  const migrated = v1 ? migrateV1(v1) : null;
  if (migrated) {
    const db = normalizeDb(migrated.collections);
    // Everything migrated is new to the cloud.
    for (const coll of ["tasks", "lists", "categories", "moments", "sessions"] as const) {
      for (const id of Object.keys(db[coll])) outbox.add(`${coll}/${id}`);
    }
    outbox.add("settings/settings");
    write(KEYS.db, { schema: SCHEMA_VERSION, db });
    write(KEYS.outbox, [...outbox]);
    return { db, outbox, migration: migrated.report, fresh: false, pruned: false };
  }
  return { db: emptyCollections(), outbox, migration: null, fresh: true, pruned: false };
}

/** Debounced writer for the db blob + outbox. */
export function createLocalWriter(mirror?: (json: string) => void, debounceMs = 300) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { db: Collections; outbox: Set<string> } | null = null;

  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!pending) return;
    const json = JSON.stringify({ schema: SCHEMA_VERSION, db: pending.db });
    try {
      localStorage.setItem(KEYS.db, json);
      localStorage.setItem(KEYS.outbox, JSON.stringify([...pending.outbox]));
    } catch {
      /* quota: the native mirror still has it */
    }
    mirror?.(json);
    pending = null;
  };

  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flush();
    });
  }

  return {
    schedule(db: Collections, outbox: Set<string>) {
      pending = { db, outbox };
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, debounceMs);
    },
    flush,
  };
}
