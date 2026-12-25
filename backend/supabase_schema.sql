-- ============================================================
-- CodeMentor AI — Canonical Supabase PostgreSQL Schema (Phase 5)
-- Verified 9 tables aligned 1:1 with backend/app/db.py & db_supabase.py
-- ============================================================

create extension if not exists "pgcrypto";

-- 1. Users table
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  full_name text not null default 'Student',
  password_hash text not null default '',
  skill_level text not null default 'Beginner' check (skill_level in ('Beginner', 'Intermediate', 'Advanced')),
  goal text not null default 'Master DSA & ace coding interviews',
  bio text not null default '',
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
  user_id uuid not null references public.users(id) on delete cascade,
  problem_id text references public.problems(id) on delete set null,
  problem_title text default '',
  topic text default 'General',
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
  user_id uuid not null references public.users(id) on delete cascade,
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
  user_id uuid not null references public.users(id) on delete cascade,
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
  user_id uuid not null references public.users(id) on delete cascade,
  mode text not null check (mode in ('explain', 'debug', 'optimize', 'review', 'generate', 'testcases', 'mentor')),
  prompt_or_code text not null,
  language text not null default 'python',
  response jsonb not null default '{}'::jsonb,
  rag_sources jsonb not null default '[]'::jsonb,
  provider text not null default 'demo',
  created_at timestamptz not null default now()
);

-- 7. Interview sessions table
create table if not exists public.interview_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  topic text not null,
  difficulty text not null check (difficulty in ('Beginner', 'Intermediate', 'Advanced')),
  question text not null,
  hint text default '',
  user_answer text default '',
  score integer,
  verdict text default '',
  feedback jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  evaluated_at timestamptz
);

-- 8. Saved Python code snippets table
create table if not exists public.saved_snippets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  title text not null,
  topic text default 'General',
  code text not null,
  notes text default '',
  is_favorite boolean not null default false,
  created_at timestamptz not null default now()
);

-- 9. User feedback table
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete set null,
  category text not null default 'suggestion' check (category in ('suggestion', 'bug', 'praise')),
  rating integer not null default 5 check (rating between 1 and 5),
  message text not null,
  created_at timestamptz not null default now()
);

-- Indexes (optimized for per-user dashboards, lookups & feeds)
create index if not exists idx_submissions_user_created on public.submissions(user_id, created_at desc);
create index if not exists idx_submissions_user_problem_status on public.submissions(user_id, problem_id, status);
create index if not exists idx_progress_user on public.learning_progress(user_id);
create index if not exists idx_quiz_user_created on public.quiz_results(user_id, created_at desc);
create index if not exists idx_ai_history_user_created on public.ai_history(user_id, created_at desc);
create index if not exists idx_interviews_user_created on public.interview_sessions(user_id, created_at desc);
create index if not exists idx_snippets_user_created on public.saved_snippets(user_id, created_at desc);
create index if not exists idx_problems_topic_difficulty on public.problems(topic, difficulty);

-- Row Level Security (RLS) on every exposed table
alter table public.users enable row level security;
alter table public.problems enable row level security;
alter table public.submissions enable row level security;
alter table public.learning_progress enable row level security;
alter table public.quiz_results enable row level security;
alter table public.ai_history enable row level security;
alter table public.interview_sessions enable row level security;
alter table public.saved_snippets enable row level security;
alter table public.feedback enable row level security;

-- Drop-then-create policies so script is safely idempotent
drop policy if exists "Problems are readable by everyone" on public.problems;
create policy "Problems are readable by everyone" on public.problems
  for select to anon, authenticated using (true);

drop policy if exists "Users manage own profile" on public.users;
create policy "Users manage own profile" on public.users
  for all to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists "Users manage own submissions" on public.submissions;
create policy "Users manage own submissions" on public.submissions
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own progress" on public.learning_progress;
create policy "Users manage own progress" on public.learning_progress
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own quiz results" on public.quiz_results;
create policy "Users manage own quiz results" on public.quiz_results
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users view own ai history" on public.ai_history;
drop policy if exists "Users manage own ai history" on public.ai_history;
create policy "Users manage own ai history" on public.ai_history
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own interviews" on public.interview_sessions;
create policy "Users manage own interviews" on public.interview_sessions
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own snippets" on public.saved_snippets;
create policy "Users manage own snippets" on public.saved_snippets
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users submit own feedback" on public.feedback;
create policy "Users submit own feedback" on public.feedback
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- Atomic user registration + learning_progress initialization (single transaction)
create or replace function public.create_user_with_progress(
  p_id uuid,
  p_email text,
  p_full_name text,
  p_password_hash text,
  p_skill_level text,
  p_topics text[]
)
returns public.users
language plpgsql
security invoker
as $$
declare
  v_user public.users;
  v_topic text;
begin
  insert into public.users (
    id, email, full_name, password_hash, skill_level, goal, bio,
    current_streak, best_streak, last_active_date, created_at
  )
  values (
    p_id, lower(trim(p_email)), coalesce(nullif(trim(p_full_name), ''), 'Student'),
    p_password_hash,
    case when p_skill_level in ('Beginner', 'Intermediate', 'Advanced') then p_skill_level else 'Beginner' end,
    'Master DSA & ace coding interviews', '',
    1, 1, current_date, now()
  )
  returning * into v_user;

  if p_topics is not null then
    foreach v_topic in array p_topics loop
      insert into public.learning_progress (
        id, user_id, topic, problems_attempted, problems_solved,
        quiz_accuracy, mastery_score, last_practiced_at
      )
      values (gen_random_uuid(), v_user.id, v_topic, 0, 0, 0.0, 0.0, now())
      on conflict (user_id, topic) do nothing;
    end loop;
  end if;

  return v_user;
end;
$$;

revoke all on function public.create_user_with_progress(uuid, text, text, text, text, text[]) from public, anon, authenticated;
grant execute on function public.create_user_with_progress(uuid, text, text, text, text, text[]) to service_role;
