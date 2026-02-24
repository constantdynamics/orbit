import { supabase, type HabitRow, type TaskRow, type ChatMessageRow, type ChallengeRow, type BossBattleRow, type TimerSessionRow } from "./supabase";
import type { Habit, BattleDayData, HabitCategory } from "@/data/habits";

/* ═══ Habits ═══ */

export function habitToRow(h: Habit, userId: string): Omit<HabitRow, "created_at"> {
  return {
    id: h.id,
    name: h.name,
    icon: h.icon,
    color: h.color,
    streak: h.streak,
    weekly: h.weekly,
    goal: h.goal,
    archived: h.archived,
    reminder_time: h.reminder_time,
    scheduled_time: h.scheduled_time,
    streak_freezes: h.streak_freezes,
    milestones_reached: h.milestones_reached,
    streak_history: h.streak_history,
    personal_record: h.personal_record,
    battle_mode: h.battle_mode,
    battle_question: h.battle_question,
    battle_cooldown_minutes: h.battle_cooldown_minutes,
    battle_today: h.battle_today,
    battle_history: h.battle_history as Record<string, BattleDayData>,
    category: h.category,
    flexible_goal: h.flexibleGoal,
    user_id: userId,
  };
}

export function rowToHabit(r: HabitRow): Habit {
  return {
    id: r.id,
    name: r.name,
    icon: r.icon,
    color: r.color,
    streak: r.streak,
    weekly: r.weekly,
    goal: r.goal,
    archived: r.archived,
    reminder_time: r.reminder_time,
    scheduled_time: r.scheduled_time,
    streak_freezes: r.streak_freezes,
    milestones_reached: r.milestones_reached,
    streak_history: r.streak_history ?? [],
    personal_record: r.personal_record ?? 0,
    battle_mode: r.battle_mode ?? false,
    battle_question: r.battle_question ?? null,
    battle_cooldown_minutes: r.battle_cooldown_minutes ?? 10,
    battle_cooldown_end: null,
    battle_today: r.battle_today ?? { good: 0, bad: 0, entries: [] },
    battle_history: (r.battle_history as Record<string, BattleDayData>) ?? {},
    category: (r as Record<string, unknown>).category as HabitCategory ?? "overig",
    flexibleGoal: (r as Record<string, unknown>).flexible_goal as boolean ?? true,
  };
}

export async function fetchHabits(userId: string): Promise<Habit[]> {
  const { data, error } = await supabase
    .from("habits")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });

  if (error) throw error;
  return (data as HabitRow[]).map(rowToHabit);
}

export async function upsertHabit(habit: Habit, userId: string) {
  const row = habitToRow(habit, userId);
  const { error } = await supabase
    .from("habits")
    .upsert(row, { onConflict: "id" });
  if (error) throw error;
}

export async function deleteHabitRow(habitId: string) {
  const { error } = await supabase
    .from("habits")
    .delete()
    .eq("id", habitId);
  if (error) throw error;
}

/* ═══ Tasks ═══ */

export async function fetchTasks(userId: string): Promise<TaskRow[]> {
  const { data, error } = await supabase
    .from("tasks")
    .select("*")
    .eq("user_id", userId)
    .order("order_index", { ascending: true });
  if (error) throw error;
  return data as TaskRow[];
}

export async function upsertTask(task: Omit<TaskRow, "created_at">) {
  const { error } = await supabase
    .from("tasks")
    .upsert(task, { onConflict: "id" });
  if (error) throw error;
}

export async function deleteTaskRow(taskId: string) {
  const { error } = await supabase.from("tasks").delete().eq("id", taskId);
  if (error) throw error;
}

/* ═══ Chat Messages ═══ */

export async function fetchMessages(userId: string): Promise<ChatMessageRow[]> {
  const { data, error } = await supabase
    .from("chat_messages")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data as ChatMessageRow[];
}

export async function insertMessage(msg: Omit<ChatMessageRow, "id" | "created_at">) {
  const { error } = await supabase.from("chat_messages").insert(msg);
  if (error) throw error;
}

/* ═══ Challenges ═══ */

export async function fetchChallenges(userId: string): Promise<ChallengeRow[]> {
  const { data, error } = await supabase
    .from("challenges")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data as ChallengeRow[];
}

export async function upsertChallenge(challenge: Omit<ChallengeRow, "created_at">) {
  const { error } = await supabase
    .from("challenges")
    .upsert(challenge, { onConflict: "id" });
  if (error) throw error;
}

/* ═══ Boss Battles ═══ */

export async function fetchBossBattles(userId: string): Promise<BossBattleRow[]> {
  const { data, error } = await supabase
    .from("boss_battles")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data as BossBattleRow[];
}

export async function upsertBossBattle(battle: Omit<BossBattleRow, "created_at">) {
  const { error } = await supabase
    .from("boss_battles")
    .upsert(battle, { onConflict: "id" });
  if (error) throw error;
}

/* ═══ Timer Sessions ═══ */

export async function fetchTimerSessions(userId: string): Promise<TimerSessionRow[]> {
  const { data, error } = await supabase
    .from("timer_sessions")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  return data as TimerSessionRow[];
}

export async function insertTimerSession(session: Omit<TimerSessionRow, "id" | "created_at">) {
  const { error } = await supabase.from("timer_sessions").insert(session);
  if (error) throw error;
}

/* ═══ Auth helper ═══ */

export async function getCurrentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}
