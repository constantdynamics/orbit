import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppState, PlannedActivity } from "@/domain/types";
import { uuid } from "@/domain/ids";
import { store } from "@/store/instance";
import { getSupabase } from "./client";
import {
  applyRemove, applyUpsert, COLLECTION_KEYS, type EntityKey,
  extractRows, SETTINGS_ROW_ID, type SettingsBlob, TOMBSTONE_KEYS,
} from "./registry";

let spaceId: string | null = null;
let userId: string | null = null;
let applyingRemote = false;
let started = false;

type Op = { key: EntityKey; id: string; data?: unknown; removed: boolean };
const queue = new Map<string, Op>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

export const getSpaceId = () => spaceId;
export const getUserId = () => userId;

// Orbit tables are namespaced so they can live alongside other apps in a shared project.
const tableFor = (key: EntityKey): string => `orbit_${key}`;

export async function startCloudSync(): Promise<void> {
  if (started) return;
  const supabase = getSupabase();
  if (!supabase) {
    store.setSyncStatus("local");
    return;
  }
  started = true;
  store.setSyncStatus("syncing");
  try {
    const user = await ensureSession(supabase);
    userId = user;
    const { id, created } = await resolveSpace(supabase, user);
    spaceId = id;

    if (created) {
      // New space → seed it with the current (local) state.
      enqueueFullState(store.getState());
    } else {
      const remote = await loadAll(supabase, id);
      applyRemote((s) => ({ ...s, ...remote }));
    }

    // Chain cloud push onto the existing commit handler (local cache stays).
    const prevCommit = store.onCommit;
    store.onCommit = (prev, next) => {
      prevCommit?.(prev, next);
      if (!applyingRemote) enqueueDiff(prev, next);
    };

    subscribeRealtime(supabase, id);
    flushSoon();
    store.setSyncStatus("synced");

    if (typeof window !== "undefined") {
      window.addEventListener("online", flushSoon);
    }
  } catch {
    store.setSyncStatus("offline");
  }
}

// Re-bind to a different space (after redeeming a pairing code or e-mail login).
export async function resyncSpace(newSpaceId: string): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) return;
  spaceId = newSpaceId;
  store.setSyncStatus("syncing");
  try {
    const remote = await loadAll(supabase, newSpaceId);
    applyRemote((s) => ({ ...s, ...remote }));
    subscribeRealtime(supabase, newSpaceId);
    store.setSyncStatus("synced");
  } catch {
    store.setSyncStatus("offline");
  }
}

async function ensureSession(supabase: SupabaseClient): Promise<string> {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user) return data.session.user.id;
  const { data: anon, error } = await supabase.auth.signInAnonymously();
  if (error || !anon.user) throw error ?? new Error("auth failed");
  return anon.user.id;
}

async function resolveSpace(supabase: SupabaseClient, uid: string): Promise<{ id: string; created: boolean }> {
  const { data: members } = await supabase.from("orbit_space_members").select("space_id").eq("user_id", uid).limit(1);
  if (members && members.length > 0) return { id: (members[0] as { space_id: string }).space_id, created: false };
  const id = uuid();
  await supabase.from("orbit_spaces").insert({ id, owner: uid });
  await supabase.from("orbit_space_members").insert({ space_id: id, user_id: uid, role: "owner" });
  return { id, created: true };
}

async function loadAll(supabase: SupabaseClient, sid: string): Promise<Partial<AppState>> {
  const patch: Partial<AppState> = {};
  for (const key of COLLECTION_KEYS) {
    let q = supabase.from(tableFor(key)).select("data").eq("space_id", sid);
    if (TOMBSTONE_KEYS.has(key)) q = q.is("deleted_at", null);
    const { data } = await q;
    const rows = ((data ?? []) as { data: unknown }[]).map((r) => r.data);
    assignCollection(patch, key, rows);
  }
  const { data: settingsRow } = await supabase.from("orbit_space_settings").select("data").eq("space_id", sid).maybeSingle();
  if (settingsRow) {
    const blob = (settingsRow as { data: SettingsBlob }).data;
    if (blob.settings) patch.settings = blob.settings;
    if (blob.engineWeights) patch.engineWeights = blob.engineWeights;
    if (blob.weekPlanner) patch.weekPlanner = blob.weekPlanner;
    patch.dailyChallengeProgress = blob.dailyChallengeProgress ?? null;
  }
  return patch;
}

function assignCollection(patch: Partial<AppState>, key: EntityKey, rows: unknown[]) {
  switch (key) {
    case "tasks": patch.tasks = rows as AppState["tasks"]; break;
    case "habits": patch.habits = rows as AppState["habits"]; break;
    // History/sessions are consumed as "most recent last" (engine variety,
    // timer stats) — the select returns rows in arbitrary order, so sort.
    case "timer_sessions":
      patch.timerSessions = (rows as AppState["timerSessions"]).sort((a, b) => a.completedAt.localeCompare(b.completedAt));
      break;
    case "challenges": patch.challenges = rows as AppState["challenges"]; break;
    case "boss_battles": patch.bossBattles = rows as AppState["bossBattles"]; break;
    case "history_events":
      patch.history = (rows as AppState["history"]).sort((a, b) => a.at.localeCompare(b.at));
      break;
    case "planned_activities":
      if (rows.length) {
        patch.weekPlan = { id: "cloud", weekLabel: "Deze week", activities: rows as PlannedActivity[], createdAt: new Date().toISOString() };
      }
      break;
    default:
      break;
  }
}

// ---- Outgoing: queue + flush ----
function enqueue(op: Op) {
  queue.set(`${op.key}:${op.id}`, op);
  flushSoon();
}

function flushSoon() {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => void flush(), 600);
}

async function flush() {
  const supabase = getSupabase();
  if (!supabase || !spaceId || !userId || queue.size === 0) return;
  const ops = Array.from(queue.values());
  queue.clear();
  const now = new Date().toISOString();
  try {
    for (const op of ops) {
      if (op.key === "space_settings") {
        await supabase.from("orbit_space_settings").upsert({ space_id: spaceId, data: op.data, updated_at: now, updated_by: userId }, { onConflict: "space_id" });
        continue;
      }
      const row: Record<string, unknown> = { id: op.id, space_id: spaceId, data: op.data, updated_at: now, updated_by: userId };
      if (TOMBSTONE_KEYS.has(op.key)) row.deleted_at = op.removed ? now : null;
      else if (op.removed) continue; // append-only: no delete
      await supabase.from(tableFor(op.key)).upsert(row, { onConflict: "id" });
    }
    store.setSyncStatus("synced");
  } catch {
    // Re-queue on failure for the next flush — but never clobber a newer op
    // that was enqueued for the same key while this flush was in flight.
    for (const op of ops) {
      const k = `${op.key}:${op.id}`;
      if (!queue.has(k)) queue.set(k, op);
    }
    store.setSyncStatus("offline");
  }
}

function enqueueDiff(prev: AppState, next: AppState) {
  for (const key of COLLECTION_KEYS) {
    const prevRows = new Map(extractRows(prev, key).map((r) => [r.id, r.data]));
    const nextRows = extractRows(next, key);
    const nextIds = new Set<string>();
    for (const r of nextRows) {
      nextIds.add(r.id);
      if (prevRows.get(r.id) !== r.data) enqueue({ key, id: r.id, data: r.data, removed: false });
    }
    if (TOMBSTONE_KEYS.has(key)) {
      for (const id of prevRows.keys()) if (!nextIds.has(id)) enqueue({ key, id, removed: true });
    }
  }
  if (
    prev.settings !== next.settings ||
    prev.engineWeights !== next.engineWeights ||
    prev.dailyChallengeProgress !== next.dailyChallengeProgress ||
    prev.weekPlanner !== next.weekPlanner
  ) {
    enqueue({ key: "space_settings", id: SETTINGS_ROW_ID, data: extractRows(next, "space_settings")[0].data, removed: false });
  }
}

function enqueueFullState(state: AppState) {
  for (const key of [...COLLECTION_KEYS, "space_settings" as EntityKey]) {
    for (const r of extractRows(state, key)) enqueue({ key, id: r.id, data: r.data, removed: false });
  }
}

// ---- Incoming: realtime ----
let channel: ReturnType<SupabaseClient["channel"]> | null = null;

function subscribeRealtime(supabase: SupabaseClient, sid: string) {
  if (channel) supabase.removeChannel(channel);
  channel = supabase.channel(`orbit:${sid}`);
  const keys: EntityKey[] = [...COLLECTION_KEYS, "space_settings"];
  for (const key of keys) {
    channel.on(
      "postgres_changes" as never,
      { event: "*", schema: "public", table: tableFor(key), filter: `space_id=eq.${sid}` } as never,
      (payload: { eventType: string; new?: Record<string, unknown>; old?: Record<string, unknown> }) => {
        const row = payload.new ?? payload.old;
        if (!row) return;
        if (row.updated_by && row.updated_by === userId) return; // ignore our own echo
        if (payload.eventType === "DELETE" || row.deleted_at) {
          applyRemote((s) => applyRemove(s, key, String(row.id)));
        } else {
          applyRemote((s) => applyUpsert(s, key, row.data));
        }
      },
    );
  }
  channel.subscribe();
}

// Apply a state change WITHOUT echoing it back to the cloud.
function applyRemote(fn: (s: AppState) => AppState) {
  applyingRemote = true;
  try {
    store.dispatch(fn);
  } finally {
    applyingRemote = false;
  }
}
