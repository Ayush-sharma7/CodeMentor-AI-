-- Migration 001: Align existing Supabase schema with Phase 5 models, constraints, indexes, and RLS.
-- Safe to run multiple times (idempotent).

-- Align public.users
alter table public.users add column if not exists password_hash text not null default '';
alter table public.users add column if not exists goal text not null default 'Master DSA & ace coding interviews';
alter table public.users add column if not exists bio text not null default '';

-- Align public.submissions
alter table public.submissions add column if not exists problem_title text default '';
alter table public.submissions add column if not exists topic text default 'General';

-- Align public.ai_history mode check to include 'review'
alter table public.ai_history drop constraint if exists ai_history_mode_check;
alter table public.ai_history
  add constraint ai_history_mode_check
  check (mode in ('explain', 'debug', 'optimize', 'review', 'generate', 'testcases', 'mentor'));

-- Add missing composite indexes
create index if not exists idx_submissions_user_problem_status on public.submissions(user_id, problem_id, status);
create index if not exists idx_interviews_user_created on public.interview_sessions(user_id, created_at desc);
create index if not exists idx_snippets_user_created on public.saved_snippets(user_id, created_at desc);
create index if not exists idx_problems_topic_difficulty on public.problems(topic, difficulty);

-- Clean duplicate policy on ai_history
drop policy if exists "Users view own ai history" on public.ai_history;
drop policy if exists "Users manage own ai history" on public.ai_history;
create policy "Users manage own ai history" on public.ai_history
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
