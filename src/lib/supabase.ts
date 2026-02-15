import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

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

/*
  Supabase SQL to create the tables:

  create table habits (
    id uuid default gen_random_uuid() primary key,
    name text not null,
    icon text not null,
    color text not null,
    streak int default 0,
    weekly boolean[] default '{false,false,false,false,false,false,false}',
    goal int default 5,
    user_id uuid references auth.users(id),
    created_at timestamptz default now()
  );

  alter table habits enable row level security;
  create policy "Users can manage own habits" on habits
    for all using (auth.uid() = user_id);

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
*/
