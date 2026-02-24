import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

/* ── Row types ── */

export type HabitRow = {
  id: string;
  name: string;
  icon: string;
  color: string;
  streak: number;
  weekly: boolean[];
  goal: number;
  user_id: string;
  created_at: string;
  archived: boolean;
  reminder_time: string | null;
  scheduled_time: string | null;
  streak_freezes: number;
  milestones_reached: number[];
  // Race fields (from HabitRacer)
  streak_history: number[];
  personal_record: number;
  // Battle fields (from HabitBattle)
  battle_mode: boolean;
  battle_question: string | null;
  battle_cooldown_minutes: number;
  battle_today: BattleDayRow;
  battle_history: Record<string, BattleDayRow>;
  // Category & flexible goal
  category: string;
  flexible_goal: boolean;
};

export type BattleDayRow = {
  good: number;
  bad: number;
  entries: { timestamp: number; result: "good" | "bad" }[];
};

export type InsightRow = {
  id: string;
  type: string;
  title: string;
  description: string;
  icon: string;
  user_id: string;
  created_at: string;
};

export type TaskRow = {
  id: string;
  title: string;
  description: string;
  priority: "high" | "medium" | "low";
  completed: boolean;
  deadline: string | null;
  timeslot: string | null;
  recurring: "none" | "daily" | "weekly" | "monthly";
  parent_id: string | null;
  order_index: number;
  user_id: string;
  created_at: string;
};

export type ChatMessageRow = {
  id: string;
  role: "user" | "assistant";
  content: string;
  user_id: string;
  created_at: string;
};

export type ChallengeRow = {
  id: string;
  title: string;
  description: string;
  icon: string;
  deadline: string;
  progress: number;
  target: number;
  completed: boolean;
  user_id: string;
  created_at: string;
};

export type BossBattleRow = {
  id: string;
  title: string;
  description: string;
  icon: string;
  steps: BossBattleStep[];
  current_step: number;
  completed: boolean;
  user_id: string;
  created_at: string;
};

export type BossBattleStep = {
  title: string;
  completed: boolean;
};

export type TimerSessionRow = {
  id: string;
  duration_minutes: number;
  task_id: string | null;
  task_name: string | null;
  completed: boolean;
  mode: "focus" | "break";
  user_id: string;
  created_at: string;
};

/*
  Supabase SQL to create the tables:

  -- ═══ Habits (with Race + Battle fields) ═══
  create table habits (
    id uuid default gen_random_uuid() primary key,
    name text not null,
    icon text not null,
    color text not null,
    streak int default 0,
    weekly boolean[] default '{false,false,false,false,false,false,false}',
    goal int default 5,
    archived boolean default false,
    reminder_time text,
    scheduled_time text,
    streak_freezes int default 3,
    milestones_reached int[] default '{}',
    -- Race fields (from HabitRacer)
    streak_history int[] default '{}',
    personal_record int default 0,
    -- Battle fields (from HabitBattle)
    battle_mode boolean default false,
    battle_question text,
    battle_cooldown_minutes int default 10,
    battle_today jsonb default '{"good":0,"bad":0,"entries":[]}',
    battle_history jsonb default '{}',
    -- Category & flexible goal
    category text default 'overig',
    flexible_goal boolean default true,
    user_id uuid references auth.users(id),
    created_at timestamptz default now()
  );

  alter table habits enable row level security;
  create policy "Users can manage own habits" on habits
    for all using (auth.uid() = user_id);

  -- ═══ Insights ═══
  create table insights (
    id uuid default gen_random_uuid() primary key,
    type text not null,
    title text not null,
    description text not null,
    icon text not null,
    user_id uuid references auth.users(id),
    created_at timestamptz default now()
  );

  alter table insights enable row level security;
  create policy "Users can read own insights" on insights
    for select using (auth.uid() = user_id);

  -- ═══ Tasks ═══
  create table tasks (
    id uuid default gen_random_uuid() primary key,
    title text not null,
    description text default '',
    priority text default 'medium' check (priority in ('high','medium','low')),
    completed boolean default false,
    deadline timestamptz,
    timeslot text,
    recurring text default 'none' check (recurring in ('none','daily','weekly','monthly')),
    parent_id uuid references tasks(id) on delete cascade,
    order_index int default 0,
    user_id uuid references auth.users(id),
    created_at timestamptz default now()
  );

  alter table tasks enable row level security;
  create policy "Users can manage own tasks" on tasks
    for all using (auth.uid() = user_id);

  -- ═══ Chat Messages ═══
  create table chat_messages (
    id uuid default gen_random_uuid() primary key,
    role text not null check (role in ('user','assistant')),
    content text not null,
    user_id uuid references auth.users(id),
    created_at timestamptz default now()
  );

  alter table chat_messages enable row level security;
  create policy "Users can manage own messages" on chat_messages
    for all using (auth.uid() = user_id);

  -- ═══ Challenges ═══
  create table challenges (
    id uuid default gen_random_uuid() primary key,
    title text not null,
    description text default '',
    icon text not null,
    deadline timestamptz not null,
    progress int default 0,
    target int default 1,
    completed boolean default false,
    user_id uuid references auth.users(id),
    created_at timestamptz default now()
  );

  alter table challenges enable row level security;
  create policy "Users can manage own challenges" on challenges
    for all using (auth.uid() = user_id);

  -- ═══ Boss Battles ═══
  create table boss_battles (
    id uuid default gen_random_uuid() primary key,
    title text not null,
    description text default '',
    icon text not null,
    steps jsonb default '[]',
    current_step int default 0,
    completed boolean default false,
    user_id uuid references auth.users(id),
    created_at timestamptz default now()
  );

  alter table boss_battles enable row level security;
  create policy "Users can manage own boss battles" on boss_battles
    for all using (auth.uid() = user_id);

  -- ═══ Timer Sessions ═══
  create table timer_sessions (
    id uuid default gen_random_uuid() primary key,
    duration_minutes int not null,
    task_id uuid references tasks(id) on delete set null,
    task_name text,
    completed boolean default false,
    mode text default 'focus' check (mode in ('focus','break')),
    user_id uuid references auth.users(id),
    created_at timestamptz default now()
  );

  alter table timer_sessions enable row level security;
  create policy "Users can manage own timer sessions" on timer_sessions
    for all using (auth.uid() = user_id);

  -- ═══ Migration: add new columns to existing habits table ═══
  -- Run this if you already have the habits table without the new fields:
  --
  -- alter table habits add column if not exists archived boolean default false;
  -- alter table habits add column if not exists reminder_time text;
  -- alter table habits add column if not exists scheduled_time text;
  -- alter table habits add column if not exists streak_freezes int default 3;
  -- alter table habits add column if not exists milestones_reached int[] default '{}';
  -- alter table habits add column if not exists streak_history int[] default '{}';
  -- alter table habits add column if not exists personal_record int default 0;
  -- alter table habits add column if not exists battle_mode boolean default false;
  -- alter table habits add column if not exists battle_question text;
  -- alter table habits add column if not exists battle_cooldown_minutes int default 10;
  -- alter table habits add column if not exists battle_today jsonb default '{"good":0,"bad":0,"entries":[]}';
  -- alter table habits add column if not exists battle_history jsonb default '{}';
  -- alter table habits add column if not exists category text default 'overig';
  -- alter table habits add column if not exists flexible_goal boolean default true;
*/
