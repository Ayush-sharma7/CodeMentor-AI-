-- ============================================================
-- CodeMentor AI — Supabase PostgreSQL Schema
-- Run this inside Supabase SQL Editor to enable cloud persistence
-- ============================================================

-- Enable UUID generation
create extension if not exists "pgcrypto";

-- 1. Users table (mirrors Supabase Auth users)
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  full_name text not null default 'Student',
  skill_level text not null default 'Beginner' check (skill_level in ('Beginner', 'Intermediate', 'Advanced')),
  current_streak integer not null default 0,
  best_streak integer not null default 0,
  last_active_date date default current_date,
  created_at timestamptz not null default now()
);

-- 2. Problems table (DSA questions bank)
create table if not exists public.problems (
  id text primary key,
  title text not null,
  topic text not null,
  difficulty text not null check (difficulty in ('Easy', 'Medium', 'Hard')),
  description text not null,
  constraints text default '',
  examples jsonb not null default '[]'::jsonb,
  hints jsonb not null default '[]'::jsonb,
  starter_code text not null default '',
  solution_code text not null default '',
  solution_explanation text not null default '',
  time_complexity text default 'O(n)',
  space_complexity text default 'O(1)',
  test_cases jsonb not null default '[]'::jsonb,
  tags jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- 3. Submissions table (submitted code runs)
create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete cascade,
  problem_id text references public.problems(id) on delete set null,
  language text not null default 'python',
  code text not null,
  status text not null check (status in ('Passed', 'Failed', 'Error', 'Timeout')),
  passed_tests integer not null default 0,
  total_tests integer not null default 0,
  runtime_ms double precision default 0,
  stdout text default '',
  stderr text default '',
  created_at timestamptz not null default now()
);

-- 4. Learning progress table (topic-wise mastery)
create table if not exists public.learning_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete cascade,
  topic text not null,
  problems_attempted integer not null default 0,
  problems_solved integer not null default 0,
  quiz_accuracy double precision not null default 0,
  mastery_score double precision not null default 0,
  last_practiced_at timestamptz not null default now(),
  unique (user_id, topic)
);

-- 5. Quiz results table
create table if not exists public.quiz_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete cascade,
  topic text not null,
  difficulty text not null check (difficulty in ('Beginner', 'Intermediate', 'Advanced')),
  score integer not null,
  total_questions integer not null,
  accuracy double precision not null,
  answers jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- 6. AI History table (Assistant interactions & RAG traces)
create table if not exists public.ai_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete cascade,
  mode text not null check (mode in ('explain', 'debug', 'optimize', 'generate', 'testcases', 'mentor')),
  prompt_or_code text not null,
  language text not null default 'python',
  response jsonb not null default '{}'::jsonb,
  rag_sources jsonb not null default '[]'::jsonb,
  provider text not null default 'demo',
  created_at timestamptz not null default now()
);

-- Useful indexes
create index if not exists idx_submissions_user on public.submissions(user_id, created_at desc);
create index if not exists idx_progress_user on public.learning_progress(user_id);
create index if not exists idx_quiz_user on public.quiz_results(user_id, created_at desc);
create index if not exists idx_ai_history_user on public.ai_history(user_id, created_at desc);

-- Row Level Security (RLS)
alter table public.users enable row level security;
alter table public.problems enable row level security;
alter table public.submissions enable row level security;
alter table public.learning_progress enable row level security;
alter table public.quiz_results enable row level security;
alter table public.ai_history enable row level security;

create policy "Problems are readable by everyone" on public.problems
  for select to anon, authenticated using (true);

create policy "Users manage own profile" on public.users
  for all to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create policy "Users manage own submissions" on public.submissions
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage own progress" on public.learning_progress
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage own quiz results" on public.quiz_results
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage own ai history" on public.ai_history
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
