-- ============================================================
-- Migration 009: AI feedback, bookmarks, spaced repetition,
-- onboarding preferences, and password reset tokens
-- ============================================================

-- User onboarding preferences (non-destructive)
alter table public.users
  add column if not exists learning_goals jsonb not null default '[]'::jsonb,
  add column if not exists preferred_direction text not null default '',
  add column if not exists onboarding_completed boolean not null default false,
  add column if not exists email_verified boolean not null default false;

-- AI response helpful / not helpful feedback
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

-- Per-user DSA problem bookmarks
create table if not exists public.problem_bookmarks (
  user_id uuid not null references public.users(id) on delete cascade,
  problem_id text not null references public.problems(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, problem_id)
);

-- Spaced repetition revision schedule (SM-2)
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

-- Hashed single-use password reset tokens (service_role ONLY)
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
