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
  learning_goals jsonb not null default '[]'::jsonb,
  preferred_direction text not null default '',
  onboarding_completed boolean not null default false,
  email_verified boolean not null default false,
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

-- ============================================================
-- Security & Reliability Tables (10–13) — service_role ONLY
-- Aligned 1:1 with backend/app/db_supabase.py & migrations/005–007
-- ============================================================

-- 10. Persistent revoked session JTIs
create table if not exists public.revoked_tokens (
  jti text primary key,
  user_id uuid references public.users(id) on delete cascade,
  expires_at bigint not null
);

create index if not exists idx_revoked_tokens_expires on public.revoked_tokens(expires_at);
create index if not exists idx_revoked_tokens_user on public.revoked_tokens(user_id);

-- 11. Per-user session invalidation timestamps (no FK so deletions remain revoked permanently)
create table if not exists public.user_session_versions (
  user_id uuid primary key,
  invalid_before bigint not null
);

-- 12. Shared multi-instance rate-limit counters
create table if not exists public.rate_limit_counters (
  bucket_key text primary key,
  window_start bigint not null,
  hit_count integer not null default 1
);

create index if not exists idx_rate_limit_window on public.rate_limit_counters(window_start);

alter table public.revoked_tokens enable row level security;
alter table public.user_session_versions enable row level security;
alter table public.rate_limit_counters enable row level security;

revoke all on public.revoked_tokens from public, anon, authenticated;
revoke all on public.user_session_versions from public, anon, authenticated;
revoke all on public.rate_limit_counters from public, anon, authenticated;

grant all on public.revoked_tokens to service_role;
grant all on public.user_session_versions to service_role;
grant all on public.rate_limit_counters to service_role;

create or replace function public.increment_rate_limit(
  p_bucket_key text,
  p_window_seconds integer,
  p_limit integer
)
returns boolean
language plpgsql
security invoker
as $$
declare
  v_now bigint := extract(epoch from now())::bigint;
  v_win bigint := (v_now / greatest(1, p_window_seconds)) * greatest(1, p_window_seconds);
  v_count integer;
begin
  delete from public.rate_limit_counters
  where window_start < (v_now - greatest(120, p_window_seconds * 2));

  insert into public.rate_limit_counters (bucket_key, window_start, hit_count)
  values (p_bucket_key, v_win, 1)
  on conflict (bucket_key) do update set
    hit_count = case
      when public.rate_limit_counters.window_start = v_win then public.rate_limit_counters.hit_count + 1
      else 1
    end,
    window_start = v_win
  returning hit_count into v_count;

  return v_count <= p_limit;
end;
$$;

revoke all on function public.increment_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.increment_rate_limit(text, integer, integer) to service_role;

create or replace function public.delete_user_and_invalidate(
  p_user_id uuid
)
returns boolean
language plpgsql
security invoker
as $$
declare
  v_now bigint := extract(epoch from now())::bigint;
  v_deleted integer;
begin
  insert into public.user_session_versions (user_id, invalid_before)
  values (p_user_id, v_now)
  on conflict (user_id) do update set invalid_before = excluded.invalid_before;

  delete from public.users where id = p_user_id;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke all on function public.delete_user_and_invalidate(uuid) from public, anon, authenticated;
grant execute on function public.delete_user_and_invalidate(uuid) to service_role;

create or replace function public.cleanup_security_state()
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_now bigint := extract(epoch from now())::bigint;
  v_tok integer;
  v_rl integer;
  v_ai integer;
begin
  delete from public.revoked_tokens where expires_at < v_now;
  get diagnostics v_tok = row_count;

  delete from public.rate_limit_counters where window_start < (v_now - 300);
  get diagnostics v_rl = row_count;

  delete from public.ai_daily_usage where usage_date < (current_date - 30);
  get diagnostics v_ai = row_count;

  return jsonb_build_object(
    'revoked_tokens_deleted', v_tok,
    'rate_limits_deleted', v_rl,
    'ai_daily_usage_deleted', v_ai
  );
end;
$$;

revoke all on function public.cleanup_security_state() from public, anon, authenticated;
grant execute on function public.cleanup_security_state() to service_role;

-- 13. Persistent cross-instance daily AI usage & token budgets
create table if not exists public.ai_daily_usage (
  subject text not null,
  usage_date date not null,
  requests integer not null default 0,
  tokens integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (subject, usage_date)
);

create index if not exists idx_ai_daily_usage_date on public.ai_daily_usage(usage_date);

alter table public.ai_daily_usage enable row level security;
revoke all on public.ai_daily_usage from public, anon, authenticated;
grant all on public.ai_daily_usage to service_role;

create or replace function public.consume_once(
  p_jti text,
  p_user_id uuid,
  p_expires_at bigint
)
returns boolean
language plpgsql
security invoker
as $$
declare
  v_now bigint := extract(epoch from now())::bigint;
  v_inserted integer;
begin
  delete from public.revoked_tokens where expires_at < v_now;

  insert into public.revoked_tokens (jti, user_id, expires_at)
  values (p_jti, p_user_id, p_expires_at)
  on conflict (jti) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted > 0;
end;
$$;

revoke all on function public.consume_once(text, uuid, bigint) from public, anon, authenticated;
grant execute on function public.consume_once(text, uuid, bigint) to service_role;

create or replace function public.release_consumed(
  p_jti text
)
returns boolean
language plpgsql
security invoker
as $$
declare
  v_deleted integer;
begin
  delete from public.revoked_tokens where jti = p_jti;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke all on function public.release_consumed(text) from public, anon, authenticated;
grant execute on function public.release_consumed(text) to service_role;

create or replace function public.record_ai_quota_usage(
  p_subject text,
  p_usage_date date,
  p_add_tokens integer
)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_reqs integer;
  v_tokens integer;
begin
  insert into public.ai_daily_usage (subject, usage_date, requests, tokens, updated_at)
  values (p_subject, p_usage_date, 1, greatest(0, coalesce(p_add_tokens, 0)), now())
  on conflict (subject, usage_date) do update set
    requests = public.ai_daily_usage.requests + 1,
    tokens = public.ai_daily_usage.tokens + greatest(0, coalesce(p_add_tokens, 0)),
    updated_at = now()
  returning requests, tokens into v_reqs, v_tokens;

  return jsonb_build_object('requests', v_reqs, 'tokens', v_tokens);
end;
$$;

revoke all on function public.record_ai_quota_usage(text, date, integer) from public, anon, authenticated;
grant execute on function public.record_ai_quota_usage(text, date, integer) to service_role;

create or replace function public.reserve_ai_quota(
  p_subject text,
  p_usage_date date,
  p_max_requests integer,
  p_max_tokens integer
)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_reqs integer;
  v_tokens integer;
begin
  if coalesce(p_max_requests, 0) <= 0 then
    return jsonb_build_object('allowed', false, 'reason', 'request_limit', 'requests', 0, 'tokens', 0);
  end if;
  if coalesce(p_max_tokens, 0) <= 0 then
    return jsonb_build_object('allowed', false, 'reason', 'token_limit', 'requests', 0, 'tokens', 0);
  end if;

  insert into public.ai_daily_usage (subject, usage_date, requests, tokens, updated_at)
  values (p_subject, p_usage_date, 1, 0, now())
  on conflict (subject, usage_date) do update set
    requests = public.ai_daily_usage.requests + 1,
    updated_at = now()
  where public.ai_daily_usage.requests < p_max_requests
    and public.ai_daily_usage.tokens < p_max_tokens
  returning requests, tokens into v_reqs, v_tokens;

  if found then
    return jsonb_build_object('allowed', true, 'reason', '', 'requests', v_reqs, 'tokens', v_tokens);
  end if;

  select requests, tokens into v_reqs, v_tokens
  from public.ai_daily_usage
  where subject = p_subject and usage_date = p_usage_date;

  if coalesce(v_reqs, 0) >= p_max_requests then
    return jsonb_build_object('allowed', false, 'reason', 'request_limit', 'requests', coalesce(v_reqs, 0), 'tokens', coalesce(v_tokens, 0));
  end if;
  return jsonb_build_object('allowed', false, 'reason', 'token_limit', 'requests', coalesce(v_reqs, 0), 'tokens', coalesce(v_tokens, 0));
end;
$$;

revoke all on function public.reserve_ai_quota(text, date, integer, integer) from public, anon, authenticated;
grant execute on function public.reserve_ai_quota(text, date, integer, integer) to service_role;

create or replace function public.add_ai_quota_tokens(
  p_subject text,
  p_usage_date date,
  p_add_tokens integer
)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_reqs integer;
  v_tokens integer;
begin
  insert into public.ai_daily_usage (subject, usage_date, requests, tokens, updated_at)
  values (p_subject, p_usage_date, 0, greatest(0, coalesce(p_add_tokens, 0)), now())
  on conflict (subject, usage_date) do update set
    tokens = public.ai_daily_usage.tokens + greatest(0, coalesce(p_add_tokens, 0)),
    updated_at = now()
  returning requests, tokens into v_reqs, v_tokens;

  return jsonb_build_object('requests', v_reqs, 'tokens', v_tokens);
end;
$$;

revoke all on function public.add_ai_quota_tokens(text, date, integer) from public, anon, authenticated;
grant execute on function public.add_ai_quota_tokens(text, date, integer) to service_role;

create or replace function public.check_security_deps()
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_has_inc boolean := exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'increment_rate_limit'
  );
  v_has_del boolean := exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'delete_user_and_invalidate'
  );
  v_has_consume boolean := exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'consume_once'
  );
  v_has_release boolean := exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'release_consumed'
  );
  v_has_quota boolean := exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'record_ai_quota_usage'
  );
  v_has_reserve boolean := exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'reserve_ai_quota'
  );
  v_has_add_tok boolean := exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'add_ai_quota_tokens'
  );
begin
  return jsonb_build_object(
    'increment_rate_limit', v_has_inc,
    'delete_user_and_invalidate', v_has_del,
    'consume_once', v_has_consume,
    'release_consumed', v_has_release,
    'record_ai_quota_usage', v_has_quota,
    'reserve_ai_quota', v_has_reserve,
    'add_ai_quota_tokens', v_has_add_tok
  );
end;
$$;

revoke all on function public.check_security_deps() from public, anon, authenticated;
grant execute on function public.check_security_deps() to service_role;

-- ============================================================
-- Tables 14–17: AI feedback, bookmarks, spaced repetition, password reset
-- Aligned 1:1 with backend/migrations/009_ai_feedback_and_learning.sql
-- ============================================================
create table if not exists public.ai_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete set null,
  history_id text default '',
  mode text not null default 'explain',
  provider text not null default 'demo',
  helpful boolean not null,
  comment text default '',
  created_at timestamptz not null default now()
);
create index if not exists idx_ai_feedback_user_created on public.ai_feedback(user_id, created_at desc);

create table if not exists public.problem_bookmarks (
  user_id uuid not null references public.users(id) on delete cascade,
  problem_id text not null references public.problems(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, problem_id)
);

create table if not exists public.revision_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  topic text not null,
  concept text default '',
  repetitions integer not null default 0,
  interval_days integer not null default 1,
  ease_factor double precision not null default 2.5,
  mistake_count integer not null default 0,
  last_quality integer not null default 2,
  next_review_date date not null default current_date,
  last_reviewed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (user_id, topic)
);
create index if not exists idx_revision_user_due on public.revision_schedules(user_id, next_review_date);

create table if not exists public.password_reset_tokens (
  token_hash text primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  expires_at bigint not null,
  used boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_pw_reset_expires on public.password_reset_tokens(expires_at);

alter table public.ai_feedback enable row level security;
alter table public.problem_bookmarks enable row level security;
alter table public.revision_schedules enable row level security;
alter table public.password_reset_tokens enable row level security;

revoke all on public.password_reset_tokens from public, anon, authenticated;
grant all on public.password_reset_tokens to service_role;

drop policy if exists "Users submit own ai feedback" on public.ai_feedback;
create policy "Users submit own ai feedback" on public.ai_feedback
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own bookmarks" on public.problem_bookmarks;
create policy "Users manage own bookmarks" on public.problem_bookmarks
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own revision schedules" on public.revision_schedules;
create policy "Users manage own revision schedules" on public.revision_schedules
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
